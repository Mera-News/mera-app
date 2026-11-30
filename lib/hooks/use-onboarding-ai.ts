// The onboarding model area for the screens (reached through components/custom/onboarding/flow/deps.ts):
// the debounced suggest hook, model reach, the warm-up and a fact's topic suggestions. The model tasks
// themselves live in mera-news-client's lib/onboarding-ai and are re-exported here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { observeFact, observeTopicsStatus } from '@/lib/database/services/fact-service';
import { generateMoreAndWait } from '@/lib/database/services/topic-planning-service';
import { deleteTopicWithDecline } from '@/lib/database/services/topic-decline-service';
import { createTopics, observeByFact } from '@/lib/database/services/topic-service';
import { isOnDeviceMode } from '@/lib/llm/on-device-gate';
import { prewarmCloudChat, useChatReadiness } from '@/lib/llm/prewarm';
import logger from '@/lib/logger';
import { builtInAvailability } from '@/lib/mera-protocol-toolkit/core/text-engine';
import { DEFAULT_HARNESS_CONFIG } from '@/lib/news-harness/core/config';
import { buildOnboardingPrompt } from '@/lib/onboarding-ai/prompts';
import { useAppLanguage, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useIsOnDeviceProcessing } from '@/lib/stores/mera-protocol-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { SUPPORTED_LANGUAGES } from '@/lib/supported-languages';
import { prewarm } from '@/modules/mera-on-device-llm';

export {
    cleanFact,
    completeFollow,
    suggestFactHints,
    suggestFollowHints,
    suggestPlaces,
    type FactVersion,
    type FollowSuggestion,
    type OnboardingCallOptions,
    type OnboardingCountry,
} from '@/lib/onboarding-ai';

export type ModelReach = 'cloud' | 'device' | 'none';

const CLOUD_DEBOUNCE_MS = 500;
const DEVICE_DEBOUNCE_MS = 900;

export interface SuggestState<T> {
    data: T | null;
    loading: boolean;
    skipped: boolean;
}

/** What the reader typed, for the minChars check: a string input, or an object with a `typed` string. */
function typedLength(input: unknown): number | null {
    if (typeof input === 'string') return input.trim().length;
    const typed = (input as { typed?: unknown } | null)?.typed;
    return typeof typed === 'string' ? typed.trim().length : null;
}

/**
 * Runs one model task for `input` after a pause, aborting the call on a new input and on unmount; only
 * the latest input's result lands. `input` null is idle. Below `minChars` typed it skips without a call.
 */
export function useOnboardingSuggest<I, T>(
    run: (input: I, opts: { language: string; signal?: AbortSignal }) => Promise<T | null>,
    input: I | null,
    opts: { debounceMs?: number; minChars?: number } = {},
): SuggestState<T> {
    const onDevice = useIsOnDeviceProcessing();
    const language = useAppLanguage();
    const [state, setState] = useState<SuggestState<T>>({ data: null, loading: false, skipped: false });
    const runRef = useRef(run);
    runRef.current = run;
    const inputRef = useRef(input);
    inputRef.current = input;
    const debounceMs = opts.debounceMs ?? (onDevice ? DEVICE_DEBOUNCE_MS : CLOUD_DEBOUNCE_MS);
    const minChars = opts.minChars ?? 0;
    // Objects are rebuilt every render; the content decides when a new call is due.
    const key = input === null ? null : JSON.stringify(input);

    useEffect(() => {
        const current = inputRef.current;
        if (current === null) {
            setState({ data: null, loading: false, skipped: false });
            return undefined;
        }
        const length = typedLength(current);
        if (length !== null && length < minChars) {
            setState({ data: null, loading: false, skipped: true });
            return undefined;
        }
        const controller = new AbortController();
        setState((s) => ({ ...s, loading: true }));
        const timer = setTimeout(() => {
            runRef.current(current, { language, signal: controller.signal }).then(
                (data) => {
                    if (!controller.signal.aborted) setState({ data, loading: false, skipped: data === null });
                },
                () => {
                    if (!controller.signal.aborted) setState({ data: null, loading: false, skipped: true });
                },
            );
        }, debounceMs);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [key, language, debounceMs, minChars]);

    return state;
}

// App-only: the client has no built-in model check. One answer per app language.
const availabilityByLanguage = new Map<string, Promise<boolean>>();
function builtInReady(language: string): Promise<boolean> {
    let known = availabilityByLanguage.get(language);
    if (!known) {
        known = builtInAvailability().then(
            (a) => a.available,
            () => false,
        );
        availabilityByLanguage.set(language, known);
    }
    return known;
}

/** Which model the onboarding tasks can reach now: the cloud needs the network and a ready ping; the phone needs neither. */
export function useOnboardingModelReach(): ModelReach {
    const connected = useNetworkStore((s) => s.isConnected);
    const onDevice = useIsOnDeviceProcessing();
    const readiness = useChatReadiness((s) => s.status);
    const language = useAppLanguage();
    const [deviceReady, setDeviceReady] = useState(false);

    useEffect(() => {
        if (!onDevice) return undefined;
        let live = true;
        setDeviceReady(false);
        void builtInReady(language).then((ok) => live && setDeviceReady(ok));
        return () => {
            live = false;
        };
    }, [onDevice, language]);

    // The phone's model needs no network; the cloud needs it and a ping that did not fail.
    if (onDevice) return deviceReady ? 'device' : 'none';
    return !connected || readiness === 'error' ? 'none' : 'cloud';
}

const warmed = new Set<string>();

/** Best-effort warm-up for the first model call; safe to call again and never throws. */
export function warmOnboardingModels(): void {
    void (async () => {
        try {
            const language = useAppLanguageStore.getState().appLanguage || 'en';
            const device = await isOnDeviceMode();
            const key = `${device ? 'device' : 'cloud'}:${language}`;
            if (warmed.has(key)) return;
            warmed.add(key);
            if (!device) {
                prewarmCloudChat({ ping: true, routing: true });
                return;
            }
            if (!(await builtInReady(language))) return;
            const name = SUPPORTED_LANGUAGES.find((l) => l.code === language)?.name ?? 'English';
            // The follow completion is the first task a reader meets; Kev loads under useModelLifecycle.
            const { system } = buildOnboardingPrompt(
                { task: 'follow-complete', country: '', typed: '', picked: [], today: '' },
                'device',
                name,
            );
            prewarm(system);
        } catch (error) {
            logger.warn('[onboarding-ai] warm-up failed', { error: String(error) });
        }
    })();
}

export interface FactTopics {
    topics: { id: string; text: string }[];
    status: 'loading' | 'ready' | 'error';
    remove(id: string): void;
    addOwn(text: string): void;
    suggestMore(): void;
}

/** A saved fact's topics as the reader sees them. `skillId` is the route that wrote the fact, when known. */
export function useFactTopicSuggestions(factId: string | null, skillId?: string): FactTopics {
    const [topics, setTopics] = useState<{ id: string; text: string }[]>([]);
    const [stored, setStored] = useState<'pending' | 'done' | 'error' | 'gone'>('pending');
    const [statement, setStatement] = useState<string | null>(null);
    const [generating, setGenerating] = useState(false);

    useEffect(() => {
        setTopics([]);
        setStatement(null);
        if (!factId) {
            setStored('done');
            return undefined;
        }
        setStored('pending');
        const subs = [
            observeByFact(factId).subscribe((rows) =>
                setTopics(rows.filter((r) => r.status === 'active' && r.weight >= 0).map((r) => ({ id: r.id, text: r.text }))),
            ),
            observeTopicsStatus(factId).subscribe(setStored),
            observeFact(factId).subscribe((f) => setStatement(f?.statement ?? null)),
        ];
        return () => subs.forEach((s) => s.unsubscribe());
    }, [factId]);

    const remove = useCallback((id: string) => {
        // The same removal as the fact page: a decline, so the topic is not suggested again.
        deleteTopicWithDecline(id).catch((error) => logger.warn('[onboarding-ai] topic remove failed', { error: String(error) }));
    }, []);

    const addOwn = useCallback(
        (text: string) => {
            const clean = text.trim();
            if (!factId || !clean) return;
            // WEIGHT IS LOAD-BEARING: a topic at 0 is never queried.
            createTopics([{ factId, text: clean, weight: DEFAULT_HARNESS_CONFIG.topicGen.llmTopicWeight, provenance: 'user' }]).catch((error) =>
                logger.warn('[onboarding-ai] topic add failed', { error: String(error) }),
            );
        },
        [factId],
    );

    const suggestMore = useCallback(() => {
        if (!factId || statement === null || generating) return;
        setGenerating(true);
        generateMoreAndWait(factId, statement, skillId ? { skillId } : {})
            .catch((error) => logger.warn('[onboarding-ai] more topics failed', { error: String(error) }))
            .finally(() => setGenerating(false));
    }, [factId, statement, generating, skillId]);

    const status: FactTopics['status'] = generating || stored === 'pending' ? 'loading' : stored === 'done' ? 'ready' : 'error';
    return useMemo(() => ({ topics, status, remove, addOwn, suggestMore }), [topics, status, remove, addOwn, suggestMore]);
}
