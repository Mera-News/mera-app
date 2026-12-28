// What a fact is waiting on or being worked on, in one set of words for its card and its page.
import { useSyncBlocked } from '@/components/custom/FeedSyncIndicator';
import type { GlyphKind } from '@/components/custom/state-glyph/StateGlyph';
import { factStartsAt, isFactWaiting } from '@/lib/database/services/fact-expiry';
import { useTranslation } from 'react-i18next';
import type { FactCardProps } from './FactCard';
import type { FactProgress } from './fact-progress';
import { WORK_GLYPH } from './fact-work';

const WORDS = {
    offline: 'sync.waitingForConnection',
    finding: 'chatTopics.finding',
    fetching: 'onboarding.v2.news.fetching',
    failed: 'chatTopics.failed',
    unloaded: 'publicationPage.newsLoadError',
    empty: 'facts.page.impactfulEmpty',
} as const satisfies Record<FactProgress, string>;

export type FactWorkInput = Pick<FactCardProps, 'fact' | 'stats' | 'work' | 'progress' | 'syncWaits' | 'readsAt'>;

export interface FactWorkSays {
    /** Set while the fact has no story yet. */
    step: FactProgress | null;
    /** Null with nothing to say. */
    words: string | null;
    /** The drawing beside the words, when Mera is at work. */
    glyph: GlyphKind | null;
    moving: boolean;
}

export function useFactWork(input: FactWorkInput | null): FactWorkSays {
    // The record mutates in place: the compiler would cache what it read the first time.
    'use no memo';
    const { t } = useTranslation();
    // A paused or signed-out scheduler skips the sync silently: say so instead of spinning.
    const blocked = useSyncBlocked(!!input?.syncWaits);
    const none = { glyph: null, moving: false };
    if (!input || (isFactWaiting(input.fact) && factStartsAt(input.fact))) return { step: null, words: null, ...none };
    const { stats, work, progress, readsAt } = input;
    const { state } = work;
    const drawn = state ? { glyph: WORK_GLYPH[state], moving: work.moving } : none;
    const step = blocked && progress === 'fetching' ? 'unloaded' : (progress ?? null);
    if (step) return { step, words: t(WORDS[step]), ...(step === state ? drawn : none) };
    if (!stats?.unread) return { step, words: null, ...none };
    // The sentence has its own full stop; inside a line it has none.
    if (readsAt) return { step, words: t('feedStatus.readsAgain', { time: readsAt }).replace(/[.。।۔]\s*$/, ''), ...none };
    const words = state === 'writing' ? t('feed.noteState.writing') : state ? t('onboarding.v2.news.reading') : null;
    return { step, words, ...drawn };
}
