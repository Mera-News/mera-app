// What a fact card says, wired once for Profile and setup: both draw the same numbers.
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useForYouDeviceProcessing, useForYouRelevanceRun } from '@/lib/stores/selectors';

import type { FactCardProps } from './FactCard';
import { factProgress, type FactProgress } from './fact-progress';
import { articleCount, factStats } from './fact-stats';
import { factIds, factWork, neverBack } from './fact-work';
import { useFactRows, type FactRows } from './use-fact-rows';
import { useFeedRuns } from './use-feed-runs';

// The furthest each fact's bar has been in the run it was in: a card that remounts does not go back.
const furthest = new Map<string, { run: string; share: number }>();

export interface FactCardState {
    /** Everything the card says. */
    props: Omit<FactCardProps, 'onPress' | 'onRemove' | 'folded'>;
    progress: FactProgress | null;
    hasTopics: boolean;
    /** What the fact's page lists, discarded left out. */
    stories: number;
}

/** A new `sessionKey` reads the snapshots and topics again. */
export function useFactCards(sessionKey: string, active: boolean): (fact: Fact) => FactCardState {
    return useFactCardOf(useFactRows(sessionKey, active), active);
}

/** For a page that already reads the rows. */
export function useFactCardOf(numbers: FactRows | null, active: boolean): (fact: Fact) => FactCardState {
    const readHeld = useReadHeld();
    const online = useNetworkStore((s) => s.isConnected);
    const relevanceRun = useForYouRelevanceRun();
    const writing = useForYouStore((s) => s.reasonsInFlightIds);
    const { isDeviceProcessing } = useForYouDeviceProcessing();
    const syncStartedAt = useSchedulerStore((s) => s.taskStartedAt['feed-sync'] ?? null);
    const syncing = useSchedulerStore((s) => s.taskCurrentStatus['feed-sync'] === 'running');
    const lastRun = useSchedulerStore((s) => s.taskLastRun['feed-sync'] ?? null);
    const runs = useFeedRuns();

    return (item) => {
        const row = numbers?.rows.get(item.id);
        const stats = factStats(row, numbers?.read, numbers?.topics.get(item.id));
        const meta = item.metadata as { topics?: unknown[]; topics_settled?: boolean; topics_empty_since?: number } | undefined;
        const hasTopics = !!meta?.topics?.length || !!stats?.topics;
        const progress = factProgress({
            topicsStatus: item.topicsStatus,
            topicsUpdatedAt: item.topicsUpdatedAt,
            createdAt: item.createdAt,
            hasTopics,
            settled: !!meta?.topics_settled,
            emptyTopics: meta?.topics_empty_since != null,
            stats,
            articles: articleCount(row),
            online,
            running: syncing,
            lastRun,
            doneStart: runs.doneStart,
            missedStart: runs.missedStart,
        });
        const work = neverBack(
            furthest,
            item.id,
            relevanceRun?.runKey ?? '',
            factWork({
                progress,
                ids: factIds(row),
                run: relevanceRun,
                writing,
                syncStartedAt,
                topicsAt: Date.parse((item.topicsStatus === 'done' ? item.topicsUpdatedAt : item.createdAt) ?? '') || 0,
                onPhone: isDeviceProcessing,
                held: readHeld.held,
                online,
                unscored: !!stats?.waiting,
            }),
        );
        return {
            props: {
                fact: item,
                stats,
                work,
                progress,
                syncWaits: progress === 'fetching' && !syncing,
                readsAt: stats?.waiting && readHeld.held ? limitUnlockTime(readHeld.resetAt) : null,
                onRetry: () => void retryTopicGeneration(item.id, item.statement),
                announce: active,
            },
            progress,
            hasTopics,
            stories: row?.groups.length ?? 0,
        };
    };
}
