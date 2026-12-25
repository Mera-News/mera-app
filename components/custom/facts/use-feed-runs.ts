// When the feed syncs a new fact waits for started. The scheduler keeps only a run's end, so the start
// is noted here as each run ends. Watched from import, so a sync under way before About you opens counts.
import { create } from 'zustand';

import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';

interface FeedRuns {
    /** Start of the run that last finished; null after a relaunch. */
    doneStart: number | null;
    /** A later run that ended without fetching. */
    missed: { start: number; failed: boolean } | null;
}

export const useFeedRuns = create<FeedRuns>(() => ({ doneStart: null, missed: null }));
export const resetFeedRuns = () => useFeedRuns.setState({ doneStart: null, missed: null });

useSchedulerStore.subscribe((s, prev) => {
    const start = prev.taskStartedAt['feed-sync'];
    const status = s.taskCurrentStatus['feed-sync'];
    // No status: a reservation dropped or a stale flag cleared, so no run ended.
    if (start == null || s.taskStartedAt['feed-sync'] != null || status == null) return;
    if (s.taskLastRun['feed-sync'] !== prev.taskLastRun['feed-sync']) useFeedRuns.setState({ doneStart: start, missed: null });
    else useFeedRuns.setState({ missed: { start, failed: status !== 'completed' } });
});
