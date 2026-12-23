// A restore keeps this phone's own "a run finished" and "synced just now" notes, and neither is in a
// backup. Real useRestoreFlow, scheduler, feed-sync task, stores and DB; faked: the backup engine, the
// iCloud provider and the restart.
jest.mock('expo-keep-awake', () => ({
    activateKeepAwakeAsync: jest.fn(async () => undefined),
    deactivateKeepAwake: jest.fn(),
}));
jest.mock('@/lib/backup/backup-service', () => ({
    runRestore: jest.fn(),
    listBackups: jest.fn(async () => ['mera-backup-2026-12-01T10-00-00-000Z.bin']),
    verifyProviderAccess: jest.fn(async () => undefined),
}));
jest.mock('@/lib/backup/providers/icloud', () => ({
    icloudProvider: { id: 'icloud', isAvailable: jest.fn(async () => true) },
    isICloudSupported: () => true,
}));
jest.mock('@/lib/toast-manager', () => ({
    toastManager: { showError: jest.fn(), showSuccess: jest.fn(), showInfo: jest.fn() },
}));

import '@/test/helpers';
import '@/lib/scheduler/tasks/feed-sync-task';

import { act, renderHook } from '@testing-library/react-native';
import { graphql } from 'msw';
import { useRestoreFlow } from '@/components/custom/backup/useRestoreFlow';
import { showsProcessingScene } from '@/components/custom/for-you/feed-status-card';
import * as appRestart from '@/lib/app-restart';
import { runRestore } from '@/lib/backup/backup-service';
import { ensureBackupKey } from '@/lib/backup/key-store';
import { icloudProvider } from '@/lib/backup/providers/icloud';
import { loadFeedMetadata } from '@/lib/database/services/article-suggestion-lifecycle';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { loadLastRunTimes, saveLastRun } from '@/lib/scheduler/scheduler-persistence';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useDatabaseStore } from '@/lib/stores/database-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useUserStore } from '@/lib/stores/user-store';
import { advanceUntilDone, server, signInFixtureAccount, useFakeClock as freezeClockAt } from '@/test/helpers';
import { cleanupFeedSync, recordOps, resetFeedSyncMemory, seedInterest, servePersona } from '../data/feed-sync/steps/support';
import { settleMachine, waitFor, watchScoring } from '../data/feed-sync/machine/support';
import { resetScheduler } from '../data/scheduler/core/support';

jest.setTimeout(60_000);

const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);
const LAST_SYNC = T0 - 30_000;

async function elapse(ms: number, stepMs = 250) {
    for (let spent = 0; spent < ms; spent += stepMs) {
        await jest.advanceTimersByTimeAsync(stepMs);
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}

let sent: ReturnType<typeof recordOps>;
const runs = () => sent.count('GetArticleIdsForPersonaForLanguage');
/** The Feed's own rule for the progress card on an empty Feed. */
const progressCard = () =>
    showsProcessingScene({ runFinished: useForYouStore.getState().lastProcessingRunFinishedAt !== null, issue: false });

beforeEach(async () => {
    resetFeedSyncMemory();
    freezeClockAt(T0);
    resetScheduler();
    watchScoring();
    jest.useRealTimers();
    await signInFixtureAccount();
    await ensureBackupKey();
    freezeClockAt(T0);
    loadApp();
    await seedInterest('I follow racing', ['formula 1']);
    server.use(servePersona({ topics: {} }));
    sent = recordOps();
    jest.mocked(runRestore).mockResolvedValue({ rowsRestored: 12 } as never);
    // What setup left behind: a finished run, and a sync 30 seconds ago.
    useForYouStore.getState().markProcessingRunFinished();
    await saveLastRun('feed-sync', LAST_SYNC);
});

afterEach(async () => {
    jest.restoreAllMocks();
    AppScheduler.dispose();
    await settleMachine();
    await waitFor(() => useSchedulerStore.getState().taskCurrentStatus['feed-sync'] !== 'running', 'the feed-sync job to end');
    cleanupFeedSync();
});

const init = () => advanceUntilDone(AppScheduler.init());

/** What the launch gate has loaded by the time the scheduler runs. */
function loadApp() {
    useUserStore.setState({ userPersona: { _id: 'persona-1' } as never });
    useDatabaseStore.setState({ ready: true });
}

async function restore() {
    const { result } = await renderHook(() =>
        useRestoreFlow({
            reachProvider: async () => icloudProvider,
            setBusy: () => {},
            fail: () => {},
            trustStoredKey: true,
        }),
    );
    await act(async () => {
        await advanceUntilDone(result.current.lookForBackup('icloud'));
    });
}

it('after the restart the Feed opens on the progress card and fetches at once', async () => {
    jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(true);
    const restart = jest.spyOn(appRestart, 'requestRestart').mockResolvedValue(undefined as never);
    await restore();
    expect(restart).toHaveBeenCalledWith('restore');

    // The relaunch: memory is gone, both stores read the disk again.
    resetScheduler();
    loadApp();
    useForYouStore.setState({ lastProcessingRunFinishedAt: LAST_SYNC });
    await useForYouStore.getState().hydrateMetadataFromDb();
    expect(progressCard()).toBe(true);

    await init();
    await elapse(10_000);
    expect(await runs()).toBe(1);
});

it('with no restart the progress card shows and a fetch starts', async () => {
    jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(false);
    jest.spyOn(appRestart, 'restartIsAvailable').mockReturnValue(false);
    await init();
    await elapse(1_000);
    expect(await runs()).toBe(0);
    let cardAtSync: boolean | null = null;
    server.events.on('request:start', () => { cardAtSync ??= progressCard(); });

    await restore();
    await elapse(5_000);
    expect(await runs()).toBe(1);
    expect(cardAtSync).toBe(true);
});

it('a failed restore leaves both notes as they were and starts nothing', async () => {
    jest.mocked(runRestore).mockRejectedValue(new Error('offline'));
    await init();
    await restore();
    await elapse(5_000);

    expect(progressCard()).toBe(false);
    expect((await loadFeedMetadata())?.lastProcessingRunFinishedAt).toBeTruthy();
    expect(await loadLastRunTimes(['feed-sync'].values())).toEqual({ 'feed-sync': LAST_SYNC });
    expect(await runs()).toBe(0);
});

/** Holds the first persona query, so one feed sync stays in flight across the restore. */
async function syncInFlight() {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    let first = true;
    server.use(graphql.query(/^GetArticleIdsForPersona/, async () => {
        if (first) { first = false; await held; }
    }));
    await init();
    void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true });
    await elapse(1_000);
    expect(useSchedulerStore.getState().taskCurrentStatus['feed-sync']).toBe('running');
    return release;
}

it('with no restart, a sync that outlasts the wait does not bring the finished stamp back, and a fresh one follows', async () => {
    jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(false);
    jest.spyOn(appRestart, 'restartIsAvailable').mockReturnValue(false);
    const release = await syncInFlight();
    await restore();
    let cardAtLastFetch: boolean | null = null;
    server.events.on('request:start', () => { cardAtLastFetch = progressCard(); });
    release();
    await elapse(10_000);
    // The fresh sync found nothing here, so it ends the card itself; it must have started on it.
    expect({ runs: await runs(), cardAtLastFetch }).toEqual({ runs: 2, cardAtLastFetch: true });
});

it('a sync that outlasts the wait and ends before the reload leaves both notes clear', async () => {
    jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(true);
    let release!: () => void;
    jest.spyOn(appRestart, 'requestRestart').mockImplementation(async () => {
        release();
        for (let i = 0; i < 400 && useSchedulerStore.getState().taskCurrentStatus['feed-sync'] === 'running'; i++) {
            await new Promise<void>((resolve) => setImmediate(resolve));
            await jest.advanceTimersByTimeAsync(5);
        }
        return undefined as never;
    });
    release = await syncInFlight();
    await restore();
    await elapse(1_000);
    expect({
        status: useSchedulerStore.getState().taskCurrentStatus['feed-sync'],
        finished: (await loadFeedMetadata())?.lastProcessingRunFinishedAt ?? null,
        lastRun: await loadLastRunTimes(['feed-sync'].values()),
    }).toEqual({ status: expect.not.stringMatching('running'), finished: null, lastRun: {} });
});

it('waits for a running sync, still showing restoring, and only then restarts', async () => {
    jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(true);
    const restart = jest.spyOn(appRestart, 'requestRestart').mockResolvedValue(undefined as never);
    const release = await syncInFlight();
    const { result } = await renderHook(() =>
        useRestoreFlow({ reachProvider: async () => icloudProvider, setBusy: () => {}, fail: () => {}, trustStoredKey: true }),
    );
    let done!: Promise<void>;
    await act(async () => {
        done = result.current.lookForBackup('icloud');
        await elapse(3_000);
    });
    expect(result.current.rstep).toBe('restoring');
    expect(restart).not.toHaveBeenCalled();
    await act(async () => {
        release();
        await advanceUntilDone(done);
    });
    expect(restart).toHaveBeenCalled();
    expect((await loadFeedMetadata())?.lastProcessingRunFinishedAt ?? null).toBeNull();
    expect(await loadLastRunTimes(['feed-sync'].values())).toEqual({});
});
