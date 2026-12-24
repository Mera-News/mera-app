// Why a follow's news can't come in right now, as the key of a line the app already has; null while it can.
import { syncFailureOf } from '@/components/custom/for-you/card-state';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useForYouSyncStatusMessage } from '@/lib/stores/selectors';

export function useNewsProblem() {
    const connected = useNetworkStore((s) => s.isConnected);
    const reachable = useNetworkStore((s) => s.serverReachable);
    const failure = syncFailureOf(useForYouSyncStatusMessage());
    // A new sync running is the app trying again: the old failure no longer counts.
    const syncing = useSchedulerStore((s) => s.taskStartedAt['feed-sync'] != null);
    if (!connected) return 'common.offlineBannerOffline' as const;
    if (!reachable) return 'common.offlineBannerServerDown' as const;
    if (failure?.kind !== 'failed' || syncing || failure.errorCode === 'no-topics-configured') return null;
    return failure.errorCode === 'auth-expired' ? ('feed.syncFailed.session' as const) : ('feed.bar.cantReach' as const);
}
