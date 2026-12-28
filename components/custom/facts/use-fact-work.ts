// What a fact is waiting on or being worked on, in one set of words for its card and its page.
import { useSyncBlocked } from '@/components/custom/FeedSyncIndicator';
import { factStartsAt, isFactWaiting } from '@/lib/database/services/fact-expiry';
import { useTranslation } from 'react-i18next';
import type { FactCardProps } from './FactCard';
import type { FactProgress } from './fact-progress';

const WORDS = {
    offline: 'sync.waitingForConnection',
    finding: 'chatTopics.finding',
    fetching: 'onboarding.v2.news.fetching',
    failed: 'chatTopics.failed',
    unloaded: 'publicationPage.newsLoadError',
    empty: 'facts.page.impactfulEmpty',
} as const satisfies Record<FactProgress, string>;

export type FactWorkInput = Pick<FactCardProps, 'fact' | 'stats' | 'reading' | 'progress' | 'syncWaits' | 'readsAt'>;

/** `step` is set while the fact has no story yet. `words` is null with nothing to say. */
export function useFactWork(input: FactWorkInput | null): { step: FactProgress | null; words: string | null } {
    // The record mutates in place: the compiler would cache what it read the first time.
    'use no memo';
    const { t } = useTranslation();
    // A paused or signed-out scheduler skips the sync silently: say so instead of spinning.
    const blocked = useSyncBlocked(!!input?.syncWaits);
    if (!input || (isFactWaiting(input.fact) && factStartsAt(input.fact))) return { step: null, words: null };
    const { stats, reading, progress, readsAt } = input;
    const step = blocked && progress === 'fetching' ? 'unloaded' : (progress ?? null);
    if (step) return { step, words: t(WORDS[step]) };
    if (!stats?.unread) return { step, words: null };
    // The sentence has its own full stop; inside a line it has none.
    if (readsAt) return { step, words: t('feedStatus.readsAgain', { time: readsAt }).replace(/[.。।۔]\s*$/, '') };
    return { step, words: reading ? t('onboarding.v2.news.reading') : null };
}
