// The onboarding model area for the screens (reached through components/custom/onboarding/flow/deps.ts):
// the debounced suggest hook, model reach, the warm-up and a fact's topic suggestions. The model tasks
// themselves live in mera-news-client's lib/onboarding-ai and are re-exported here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { observeTopicsStatus } from '@/lib/database/services/fact-service';
import { generateMoreAndWait } from '@/lib/database/services/topic-planning-service';
import { observeByFact } from '@/lib/database/services/topic-service';
import { isOnDeviceMode } from '@/lib/llm/on-device-gate';
import { prewarmCloudChat, useChatReadiness } from '@/lib/llm/prewarm';
import logger from '@/lib/logger';
import { builtInAvailability } from '@/lib/mera-protocol-toolkit/core/text-engine';
import { buildOnboardingPrompt } from '@/lib/onboarding-ai/prompts';
import { useAppLanguage, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useIsOnDeviceProcessing } from '@/lib/stores/mera-protocol-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { SUPPORTED_LANGUAGES } from '@/lib/supported-languages';
import { prewarm } from '@/modules/mera-on-device-llm';

export {
    cleanFact,
    completeFollow,
    suggestFollowHints,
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
        // A new fetch replaces the last query's rows, never shows them while the next
        // one loads (a stale row is not the answer to what the reader just typed).
        setState({ data: null, loading: true, skipped: false });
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
    /** Ask for the fact's topics again (a quiet retry after they failed). */
    retry(): void;
    /** More topics for the fact, as the chat's "Find more topics" does: how many were added, or null when it failed. */
    findMore(skillId?: string): Promise<number | null>;
}

/** A saved fact's active topics, read only (the onboarding page shows them and offers no edit). */
export function useFactTopicSuggestions(factId: string | null, statement?: string): FactTopics {
    const [topics, setTopics] = useState<{ id: string; text: string }[]>([]);
    // Tagged with its fact, so a new fact never reads the last one's status for a render.
    const [stored, setStored] = useState<{ id: string; value: 'pending' | 'done' | 'error' | 'gone' } | null>(null);

    useEffect(() => {
        setTopics([]);
        if (!factId) return undefined;
        const subs = [
            observeByFact(factId).subscribe((rows) =>
                setTopics(rows.filter((r) => r.status === 'active' && r.weight >= 0).map((r) => ({ id: r.id, text: r.text }))),
            ),
            observeTopicsStatus(factId).subscribe((value) => setStored({ id: factId, value })),
        ];
        return () => subs.forEach((s) => s.unsubscribe());
    }, [factId]);

    const value = !factId ? 'done' : stored?.id === factId ? stored.value : 'pending';
    const status: FactTopics['status'] = value === 'pending' ? 'loading' : value === 'done' ? 'ready' : 'error';
    const retry = useCallback(() => {
        if (!factId || !statement) return;
        setStored({ id: factId, value: 'pending' });
        generateMoreAndWait(factId, statement).catch((error: unknown) =>
            logger.warn('[onboarding-ai] topics retry failed', { error: String(error) }),
        );
    }, [factId, statement]);
    const findMore = useCallback(
        async (skillId?: string): Promise<number | null> => {
            if (!factId || !statement) return null;
            try {
                const out = await generateMoreAndWait(factId, statement, skillId ? { skillId } : {});
                return out.mode === 'skipped' ? null : out.added;
            } catch (error) {
                logger.warn('[onboarding-ai] find more topics failed', { error: String(error) });
                return null;
            }
        },
        [factId, statement],
    );
    return useMemo(() => ({ topics, status, retry, findMore }), [topics, status, retry, findMore]);
}
