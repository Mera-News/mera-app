// The feed-sync hooks, shared by the Feed tab (components/custom/feed/
// FeedScreen) and the Dashboard (for_you / components/custom/for-you/
// ForYouScreen).
//
// This file used to also export a `FeedSyncIndicator` COMPONENT that mounted the
// full-width status bar on both headers. The bar is gone (see
// for-you/FeedStatusIndicator + FeedStatusPanel, which split it into a glyph
// beside the title and a panel below it), and the component went with it: its
// two halves now sit in different rows of the header, so the screens compose
// them directly. The hooks below stayed exactly as they were — they are the
// pull-to-refresh contract and several screens depend on them.
//
// ── Why the scheduler flag and not just the for-you store ──
// The Dashboard's old `isFeedProcessing` derivation is driven by
// `useForYouStore.syncStatusMessage`, which is only ever written by
// `publishSyncStatus`. Its FIRST happy-path call is `'hydrating'` (deep inside
// FeedSyncMachine) — i.e. after the snapshot load, the keep-awake, the
// pipeline-status check, two network round-trips and the diff. And it is
// skipped ENTIRELY on the deliberately-silent `missingIds.length === 0` branch
// and when the scoring pipeline is already running. So on a typical refresh the
// shimmer never appeared at all, and it could never satisfy "I want the loader
// on the same frame as my pull".
//
// `useSchedulerStore.taskCurrentStatus['feed-sync']` can: `AppScheduler.trigger`
// runs synchronously through `reserveTask(task.name)` (a plain zustand `set()`)
// BEFORE its first `await persistence.createJob(...)`, and feed-sync is
// `exclusive: true` so the reservation always fires. A subscriber therefore
// re-renders on the same JS tick as the pull.
//
// Visibility is `schedulerRunning || isFeedProcessing`: the scheduler flag gives
// instant on/off, the store-derived flag keeps the richer phase detail and
// covers the cloud/on-device scoring tail that outlives the scheduler job.

import logger from '@/lib/logger';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { getAiAccess } from '@/lib/stores/subscription-store';
import {
    useForYouAsyncJobPhase,
    useForYouDeviceProcessing,
    useForYouSyncStatusMessage,
} from '@/lib/stores/selectors';
import { useCallback, useEffect, useRef, useState } from 'react';

/** The scheduler task both screens pull-to-refresh against. */
export const FEED_SYNC_TASK = 'feed-sync';

/**
 * Any client-visible fetch/scoring work still in flight, derived purely from the
 * for-you store. Lifted verbatim out of ForYouScreen/FeedScreen, which had
 * identical copies — both still need it for their empty-state chain
 * (FeedProcessingCard vs the counts card) and header auto-reveal, so it stays a
 * standalone hook rather than being buried in the component.
 *
 * Deliberately does NOT fold in the scheduler flag: the empty-state chain reads
 * this too, and "a scheduler job is enqueued" is not the same claim as "there is
 * feed work in flight". The scheduler flag is OR-ed in at the indicator only.
 *
 * THIRD READER, and it OR-s the two exactly as the indicator does:
 * `components/custom/processing/use-processing-snapshot.ts` takes
 * `useFeedSyncRunning() || useIsFeedProcessing()` as the processing area's
 * visibility predicate, and takes both as separate inputs to the stage
 * resolver. That is a deliberate reuse and not a fork, and the reason is the
 * note below about the first happy-path publish being `hydrating`: an area
 * driven off `syncStatusMessage` alone appears seconds after the pull, or never
 * on the `missingIds.length === 0` branch. `reserveTask` is a synchronous
 * `set()`, so the scheduler flag lights on the same JS tick as the pull, which
 * is what makes the area appear on the same frame. If this predicate is ever
 * narrowed, that surface breaks with it and nothing here will say so.
 *
 * Round-4 B note (preserved): the `unscoredCount > 0` term is intentionally
 * absent — deliberately-deferred rows (a sub-25 quantum waiting for the next
 * batch) are NOT "processing", so the indicator must not spin while they wait.
 * `useFeedStatusMode` folds them in as its own `deferred` mode, which draws
 * nothing and surfaces only inside the detail panel.
 */
export function useIsFeedProcessing(): boolean {
    const asyncJobPhase = useForYouAsyncJobPhase();
    const local = useIsFeedWorkingLocally();
    return local || asyncJobPhase !== 'idle';
}

/**
 * The PHONE itself is working on the feed: the sync machine is fetching,
 * downloading or grouping (any state but idle / done / failed /
 * paused-offline), or on-device scoring is running.
 *
 * Narrower than `useIsFeedProcessing`, which also counts a cloud scoring
 * batch that is only WAITING on the server (`asyncJobPhase` relevance /
 * reasons). Such a wait can last up to BATCH_STALE_MS (15 min) per attempt
 * and survives a relaunch, since the phase is restored from the persisted
 * run. `useIsFeedMarkActive` (for-you/use-mark-active.ts) builds on it, adding
 * the server phase with a no-progress stale guard.
 */
export function useIsFeedWorkingLocally(): boolean {
    const { isDeviceProcessing } = useForYouDeviceProcessing();
    const syncStatusMessage = useForYouSyncStatusMessage();

    const isAnySyncActive =
        syncStatusMessage !== null &&
        syncStatusMessage.state !== 'idle' &&
        syncStatusMessage.state !== 'done' &&
        syncStatusMessage.state !== 'failed' &&
        syncStatusMessage.state !== 'paused-offline';

    return isAnySyncActive || isDeviceProcessing;
}

/**
 * Reactive "the feed-sync scheduler job is running right now".
 *
 * `=== 'running'` and NOT truthiness: `taskCurrentStatus` is never reset to
 * `null` on success — it goes to `'completed'` / `'failed'` / `'retrying'`, all
 * of which are truthy. Also note this is a field selector, not the store's
 * `isRunning` METHOD: that one is `get()`-based and therefore non-reactive.
 */
export function useFeedSyncRunning(): boolean {
    return useSchedulerStore((s) => s.taskCurrentStatus[FEED_SYNC_TASK] === 'running');
}

const ENDED: ReadonlySet<string | null | undefined> = new Set(['completed', 'failed', 'retrying']);

/** How long an online launch waits for a feed-sync to end. The scheduler skips a blocked one silently
 *  (no token, session needs sign-in, paused), so past this it counts as a failed attempt. */
const BLOCKED_SYNC_MS = 10_000;

/** A feed-sync has ended since the app started, whatever its result (the status is memory-only), or
 *  none could start. A run still going past the wait shows as processing, so it is never cut short. */
export function useFeedSyncAttempted(): boolean {
    const ended = useSchedulerStore((s) => ENDED.has(s.taskCurrentStatus[FEED_SYNC_TASK]));
    const blocked = useSyncBlocked(!ended);
    return ended || blocked;
}

/** True once a sync has been waited for that long online, with none to show. */
export function useSyncBlocked(waiting: boolean): boolean {
    const online = useNetworkStore((s) => s.isConnected);
    const [blocked, setBlocked] = useState(false);
    useEffect(() => {
        if (!waiting || !online) return undefined;
        const id = setTimeout(() => setBlocked(true), BLOCKED_SYNC_MS);
        return () => {
            clearTimeout(id);
            setBlocked(false);
        };
    }, [waiting, online]);
    return blocked;
}

export interface FeedSyncRefresh {
    /** Bind straight to `<RefreshControl refreshing={...} />`. */
    readonly refreshing: boolean;
    /** Bind straight to `<RefreshControl onRefresh={...} />`. */
    readonly onRefresh: () => void;
}

/**
 * The shared pull-to-refresh handler for both feed surfaces.
 *
 * `refreshing` tracks the REAL scheduler job, not local state, but only for a
 * pull the user actually made. Two separate requirements pull in opposite
 * directions here:
 *
 *  - The spinner must not collapse on a no-op. `AppScheduler.trigger` has four
 *    silent early-returns — task paused, already-running-and-exclusive,
 *    scheduler suspended, and the observationally identical FeedSyncMachine
 *    pipeline-running return — three of which resolve in the SAME tick. The old
 *    `setRefreshing(true); await trigger(); setRefreshing(false)` therefore
 *    flashed and vanished, and the user saw nothing. Hence the scheduler flag.
 *  - The spinner must not appear UNPROMPTED. feed-sync also runs on a FIVE
 *    MINUTE tick (`frequency: 5 * 60 * 1000`, `lib/scheduler/tasks/feed-sync-task.ts`
 *    — not 60s, which this comment claimed for a long time), on foreground,
 *    and on network reconnect. Binding the RefreshControl to the
 *    raw scheduler flag would drop the native spinner over the list during
 *    every one of those, mid-read, with no gesture behind it.
 *
 * So: `schedulerRunning && userPulled`. The header spinner (which is chrome, not
 * a modal overlay) still reflects every sync via `useFeedStatusMode`, which
 * folds in this same `useFeedSyncRunning()` — that is the "loader" the pull is
 * meant to confirm, and it lights on the same JS tick as `reserveTask`.
 *
 * The two guards below are read BEFORE calling `trigger()`. There is no TOCTOU
 * window because `reserveTask` is synchronous, so a concurrent trigger has
 * already flipped the flag by the time we look.
 *
 * @param onPullStart Fired on every pull, before any guard — the screens pass
 *   their collapsible-header `reveal()` so the status chrome is on screen even
 *   when the pull is a no-op.
 * @param onPullAccepted Fired only once the pull has cleared the offline +
 *   auth-paused guards — i.e. a sync really is going to run. The Feed tab hangs
 *   its force card-eviction sweep here so an offline pull can't wipe every card
 *   with no sync able to refill it.
 */
export function useFeedSyncRefresh(
    onPullStart?: () => void,
    onPullAccepted?: () => void,
): FeedSyncRefresh {
    const schedulerRunning = useFeedSyncRunning();
    const [userPulled, setUserPulled] = useState(false);

    // Release the spinner when the run this pull was waiting on ends. Keyed off
    // the scheduler flag rather than the trigger promise so a run that outlives
    // the promise (or was already in flight when the user pulled) still holds
    // the control down for its real duration.
    useEffect(() => {
        if (!schedulerRunning && userPulled) setUserPulled(false);
    }, [schedulerRunning, userPulled]);

    // Held in a ref so the RefreshControl's onRefresh identity is stable even if
    // a caller passes an inline closure.
    const onPullStartRef = useRef(onPullStart);
    onPullStartRef.current = onPullStart;

    // Same rationale as onPullStartRef — must not enter onRefresh's dep array.
    const onPullAcceptedRef = useRef(onPullAccepted);
    onPullAcceptedRef.current = onPullAccepted;

    const onRefresh = useCallback(() => {
        onPullStartRef.current?.();

        // `trigger()` deliberately bypasses `_conditionsMet`, so an offline pull
        // would enqueue and run a doomed job, fail it, and schedule a 30s retry
        // — pinning the spinner for the whole doomed attempt. Short-circuit to
        // the offline notice this component already renders.
        if (!useNetworkStore.getState().isConnected) {
            logger.info('[FeedSyncIndicator] pull-to-refresh skipped — offline');
            return;
        }

        // Mera News Free. `trigger()` bypasses `_conditionsMet`, so the task's
        // own aiAccess condition does NOT cover this path — without the check
        // here, every pull would run a doomed sync that 402s. The free-tier
        // card pinned at the top of the list is the explanation; the spinner
        // has nothing to add.
        if (getAiAccess() === 'locked') {
            logger.info('[FeedSyncIndicator] pull-to-refresh skipped — Mera News Free');
            return;
        }

        // Paused means the auth-failure breaker took feed-sync offline. Spinning
        // silently would be a lie; the account gate (shown on the next
        // foreground or launch, never mid-read) is the recovery path.
        if (AppScheduler.isPaused(FEED_SYNC_TASK)) {
            logger.info('[FeedSyncIndicator] pull-to-refresh skipped — feed-sync paused (auth breaker)');
            return;
        }

        // Past the guards, this pull owns the spinner until the run ends.
        setUserPulled(true);
        onPullAcceptedRef.current?.();

        // Already running: skip the trigger entirely — a sync genuinely is in
        // flight, so holding the control down is honest, and re-triggering
        // would be a no-op anyway (feed-sync is exclusive).
        if (useSchedulerStore.getState().isRunning(FEED_SYNC_TASK)) return;

        void AppScheduler.trigger(FEED_SYNC_TASK)
            .then((outcome) => {
                // REDUNDANT BY DESIGN, and measured to be so: the effect above
                // already clears userPulled on the next render, because a
                // debounced pull never raises schedulerRunning and its
                // `!schedulerRunning && userPulled` condition is therefore true
                // immediately. Removing this line changes no observable
                // behaviour and fails no test — that was checked, not assumed.
                //
                // It stays because it makes the debounced path legible where the
                // decision is made, rather than leaving a reader to derive the
                // release from an effect declared forty lines earlier. Do not
                // add a test claiming to guard it; the tests below pin the
                // observable contract (a debounced pull leaves the control down
                // for nobody), which is the thing worth protecting.
                //
                // Deliberately no spinner hold and no message: the pull did not
                // start a sync, and animating one would be a 'working...' the
                // user cannot act on. The honest signal is the feed not
                // changing.
                if (outcome === 'debounced') setUserPulled(false);
            })
            .catch((err: unknown) => {
                logger.captureException(err, {
                    tags: { component: 'FeedSyncIndicator', method: 'pull-to-refresh' },
                });
            });
    }, []);

    return { refreshing: schedulerRunning && userPulled, onRefresh };
}
