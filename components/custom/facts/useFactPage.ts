import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { factFeedLevel, observeFact, observeFacts, setFactFeedLevel, type FactFeedLevel } from '@/lib/database/services/fact-service';
import { removeFactFromTap } from '@/lib/chat-session/fact-removal';
import { TOPICS_ASK_REMOVAL } from '@/lib/database/services/topic-generation-status-service';
import { addSuppression, getActive as getActiveSuppressions, retireSuppression } from '@/lib/database/services/suppression-service';
import { deleteTopicWithDecline, listDeclinedTopics, recordDecline, removeDecline } from '@/lib/database/services/topic-decline-service';
import { generateMoreAndWait, holdFactOnScreen, promisesRemoval } from '@/lib/database/services/topic-planning-service';
import { createTopics, normalizeTopicText, observeByFact, reactivate, retire } from '@/lib/database/services/topic-service';
import logger from '@/lib/logger';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { DEFAULT_HARNESS_CONFIG } from '@/lib/news-harness/core/config';
import { toastManager } from '@/lib/toast-manager';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useTranslation } from 'react-i18next';
import { confirmDeleteFact } from './delete-fact';
import { setConfirmTopicDelete, shouldConfirmTopicDelete } from './topic-delete-confirm';
import { sentenceCase } from './sentence-case';

const GENERATE_MORE_TOPIC_COUNT = 10;
/** A typed Show less of phrase: a soft filter that never expires (owner Y4). */
const SOFT_STRENGTH = 0.5;

type Tab = 'articles' | 'topics' | 'config';
interface TopicRow {
    readonly id: string;
    readonly text: string;
}
interface Chip {
    readonly key: string;
    readonly text: string;
    readonly remove: () => Promise<void>;
}

export function useFactPage({
    factId,
    statement,
    active,
}: {
    readonly factId: string;
    readonly statement: string;
    /** The page is in front. */
    readonly active: boolean;
}) {
    const { t } = useTranslation();

    const [tab, setTab] = useState<Tab>('articles');

    // ── The fact and its topics ────────────────────────────────────────────
    const [fact, setFact] = useState<Fact | null>(null);
    useEffect(() => {
        const sub = observeFact(factId).subscribe(setFact);
        return () => sub.unsubscribe();
    }, [factId]);

    // The fact can go while its page is open: Edit replaces it under a new id (one batch, so the one
    // fact not seen before is its replacement), or it is deleted elsewhere. `leaving` is this page's
    // own delete, which goes back by itself.
    const leaving = useRef(false);
    const [gone, setGone] = useState<{ next: Fact | null } | null>(null);
    useEffect(() => {
        let known: Set<string> | null = null;
        const sub = observeFacts().subscribe((all) => {
            if (all.some((f) => f.id === factId)) {
                known = new Set(all.map((f) => f.id));
            } else if (known) {
                const fresh = all.filter((f) => !known?.has(f.id));
                known = null;
                if (!leaving.current) setGone({ next: fresh.length === 1 ? fresh[0] : null });
            }
        });
        return () => sub.unsubscribe();
    }, [factId]);
    // Only once in front: the chat that did it may be the screen on top.
    useEffect(() => {
        if (!gone || !active) return;
        setGone(null);
        if (gone.next) {
            router.replace({
                pathname: '/logged-in/app_container/feed/interest',
                params: { factId: gone.next.id, statement: gone.next.statement },
            });
        } else if (router.canGoBack()) router.back();
    }, [gone, active]);

    // A fact being viewed is never auto-deleted under the reader.
    useEffect(() => holdFactOnScreen(factId), [factId]);

    const [topics, setTopics] = useState<TopicRow[]>([]);
    const [turnedDown, setTurnedDown] = useState<{ id: string; text: string; negative: boolean }[]>([]);
    useEffect(() => {
        const sub = observeByFact(factId).subscribe((rows) => {
            setTopics(rows.filter((r) => r.status === 'active' && r.weight >= 0).map((r) => ({ id: r.id, text: r.text })));
            setTurnedDown(
                rows
                    .filter((r) => r.status === 'suppressed' || (r.status === 'active' && r.weight < 0))
                    .map((r) => ({ id: r.id, text: r.text, negative: r.weight < 0 })),
            );
        });
        return () => sub.unsubscribe();
    }, [factId]);

    const [declines, setDeclines] = useState<{ id: string; text: string }[]>([]);
    useEffect(() => {
        const sub = listDeclinedTopics().subscribe((rows) =>
            setDeclines(rows.filter((r) => r.sourceFactId === factId).map((r) => ({ id: r.id, text: r.text }))),
        );
        return () => sub.unsubscribe();
    }, [factId]);

    // ── Header: menu, title block, influence ───────────────────────────────
    const displayStatement = sentenceCase(fact?.statement ?? statement);
    const [menuOpen, setMenuOpen] = useState(false);
    const pendingMenu = useRef<'edit' | 'delete' | null>(null);
    const onMenuClosed = useCallback(async () => {
        const choice = pendingMenu.current;
        pendingMenu.current = null;
        if (!choice || !fact) return;
        if (choice === 'edit') {
            openMeraChat({ kind: 'persona' }, { draft: t('meraDraft.changeInterest', { statement: displayStatement }) });
            return;
        }
        leaving.current = true;
        if (!(await confirmDeleteFact(fact, t))) leaving.current = false;
        else if (router.canGoBack()) router.back();
    }, [fact, displayStatement, t]);

    // Feed level: the lowest band this fact's stories show at. Optimistic mirror of the stored level.
    const [feedLevel, setFeedLevelState] = useState<FactFeedLevel>('low');
    useEffect(() => {
        setFeedLevelState(factFeedLevel(fact?.metadata));
    }, [fact?.id, fact?.metadata]);
    const setFeedLevel = useCallback(
        async (next: FactFeedLevel) => {
            if (!fact || next === feedLevel) return;
            const prev = feedLevel;
            setFeedLevelState(next);
            try {
                await setFactFeedLevel(fact.id, next);
            } catch (err) {
                setFeedLevelState(prev);
                logger.warn('[FactPage] feed level write failed', { factId: fact.id, error: String(err) });
            }
        },
        [fact, feedLevel],
    );

    // ── Topics: turn down, add, suggest more, retry ────────────────────────
    // A topic's delete is one tap; it asks first until "Don't ask again" is
    // ticked (topic-delete-confirm.ts; Settings › Your data turns it back on).
    const [confirmTopic, setConfirmTopic] = useState<TopicRow | null>(null);
    const [dontAsk, setDontAsk] = useState(false);
    const deleteTopic = useCallback(
        (topic: TopicRow) => {
            // A permanent decline: the persona agent never proposes it again
            // until it is lifted from the Show less of field below.
            deleteTopicWithDecline(topic.id).catch((error) =>
                logger.error('[FactPage] topic delete failed', error, { factId, topicId: topic.id }),
            );
        },
        [factId],
    );
    const askDeleteTopic = useCallback(
        async (topic: TopicRow) => {
            if (!(await shouldConfirmTopicDelete())) {
                deleteTopic(topic);
                return;
            }
            setDontAsk(false);
            setConfirmTopic(topic);
        },
        [deleteTopic],
    );
    const confirmDeleteTopic = useCallback(() => {
        const topic = confirmTopic;
        setConfirmTopic(null);
        if (!topic) return;
        if (dontAsk) void setConfirmTopicDelete(false);
        deleteTopic(topic);
    }, [confirmTopic, dontAsk, deleteTopic]);

    const [addOpen, setAddOpen] = useState(false);
    const [addText, setAddText] = useState('');
    const [adding, setAdding] = useState(false);
    const confirmAdd = useCallback(async () => {
        const text = addText.trim();
        if (!text) return;
        setAdding(true);
        try {
            // WEIGHT IS LOAD-BEARING: a topic at 0 is never queried.
            await createTopics([{ factId, text, weight: DEFAULT_HARNESS_CONFIG.topicGen.llmTopicWeight }]);
            setAddOpen(false);
            setAddText('');
        } catch (error) {
            logger.error('[FactPage] addTopic failed', error, { factId });
        } finally {
            setAdding(false);
        }
    }, [addText, factId]);

    // Suggest more starts at once. Rows that were not there at the tap are New.
    const [suggesting, setSuggesting] = useState(false);
    const [knownIds, setKnownIds] = useState<Set<string> | null>(null);
    const suggestMore = useCallback(async () => {
        if (!fact || suggesting) return;
        setKnownIds(new Set(topics.map((x) => x.id)));
        setSuggesting(true);
        const failed = () =>
            toastManager.showError(t('configPanel.generateMoreTopicsFailedTitle'), t('chatTopics.moreFailed'));
        let line: string | null = null;
        try {
            const out = await generateMoreAndWait(fact.id, fact.statement, { count: GENERATE_MORE_TOPIC_COUNT });
            if (out.mode === 'skipped') {
                line = t('chatTopics.moreFailed');
                failed();
            } else if (out.added > 0) {
                line = t('chatTopics.added', { count: out.added });
                toastManager.showInfo(line);
            } else {
                line = t('chatTopics.nothingNew');
                toastManager.showInfo(line);
            }
        } catch (error) {
            logger.error('[FactPage] generateMoreTopics failed', error, { factId: fact.id });
            line = t('chatTopics.moreFailed');
            failed();
        }
        AccessibilityInfo.announceForAccessibility(line);
        setSuggesting(false);
    }, [fact, suggesting, topics, t]);

    // topics_status: null renders like done; retry is an enqueue, so its busy
    // state follows the status leaving 'error', never the call settling.
    const status = fact?.topicsStatus ?? 'done';
    const [retrying, setRetrying] = useState(false);
    useEffect(() => {
        if (status !== 'error') setRetrying(false);
    }, [status]);

    // ── Show less of ───────────────────────────────────────────────────────
    const chips: Chip[] = useMemo(() => {
        const seen = new Set<string>();
        const out: Chip[] = [];
        for (const d of declines) {
            const key = normalizeTopicText(d.text);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
                key: `d:${d.id}`,
                text: d.text,
                remove: async () => {
                    await removeDecline(d.id);
                    // A phrase typed here also wrote a filter: lift that. A
                    // topic turned down from its ••• wrote none: bring it back.
                    const filters = (await getActiveSuppressions()).filter((s) => normalizeTopicText(s.pattern) === key);
                    if (filters.length > 0) {
                        await Promise.all(filters.map((s) => retireSuppression(s.id)));
                    } else {
                        await createTopics([{ factId, text: d.text, weight: DEFAULT_HARNESS_CONFIG.topicGen.llmTopicWeight }]);
                    }
                },
            });
        }
        for (const topic of turnedDown) {
            const key = normalizeTopicText(topic.text);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
                key: `t:${topic.id}`,
                text: topic.text,
                // A negative topic pulls stories down: retire it. A suppressed
                // one was a real interest: make it active again.
                remove: () => (topic.negative ? retire(topic.id) : reactivate(topic.id)),
            });
        }
        return out;
    }, [declines, turnedDown, factId]);

    const [phrase, setPhrase] = useState('');
    const addPhrase = useCallback(async () => {
        const text = phrase.trim();
        if (!text) return;
        setPhrase('');
        try {
            await recordDecline(text, factId);
            await addSuppression({ pattern: text, keywords: [text], strength: SOFT_STRENGTH, source: 'user', expiresAt: null });
        } catch (error) {
            logger.error('[FactPage] add phrase failed', error, { factId });
        }
    }, [phrase, factId]);

    // The empty list's line: a fact Mera may remove says so, any other just has none.
    // Empty with the chat closed: the tap removes it, then Mera asks what to save instead.
    const askRemoval =
        topics.length === 0 && status === 'done' && (fact?.metadata as Record<string, unknown> | undefined)?.[TOPICS_ASK_REMOVAL] === true;
    const seeWhatToSave = useCallback(async () => {
        if (!fact) return;
        leaving.current = true;
        if (!(await removeFactFromTap(fact.id, fact.statement))) leaving.current = false;
        else if (router.canGoBack()) router.back();
    }, [fact]);

    const emptyLine = fact && promisesRemoval(fact) ? t('chatTopics.emptyDeletable') : t('chatTopics.none');

    return {
        tab,
        setTab,
        fact,
        topics,
        displayStatement,
        setMenuOpen,
        menuOpen,
        pendingMenu,
        onMenuClosed,
        feedLevel,
        setFeedLevel,
        confirmTopic,
        setConfirmTopic,
        dontAsk,
        setDontAsk,
        askDeleteTopic,
        confirmDeleteTopic,
        addOpen,
        setAddOpen,
        addText,
        setAddText,
        adding,
        confirmAdd,
        suggesting,
        suggestMore,
        askRemoval,
        seeWhatToSave,
        emptyLine,
        knownIds,
        status,
        retrying,
        setRetrying,
        chips,
        phrase,
        setPhrase,
        addPhrase,
    };
}

export type { TopicRow };
