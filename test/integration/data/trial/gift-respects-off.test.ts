// Free days given by the server never turn Mera AI on for a reader who switched it off. Each case
// switches it off, lets billing answer with a running trial, and then looks at what a caller can see:
// access, what reached a model, the "ends soon" reminder, and that one tap turns it on again.
//
// Real host, stores, scheduler entry points, feed-sync machine, scoring pipeline, backup export and
// import, in-memory DB, MSW and the gateway mock. Faked at the edge: notifications, the router, the
// OS task registry, keep-awake, the on-device models, the file system and the cloud backup provider.
jest.mock('expo-task-manager', () => require('../background/native-fakes').taskManagerModule);
jest.mock('expo-background-task', () => require('../background/native-fakes').backgroundTaskModule);
jest.mock('expo-keep-awake', () => ({
    activateKeepAwakeAsync: jest.fn(async () => undefined),
    deactivateKeepAwake: jest.fn(),
}));
jest.mock('expo-file-system', () => require('@/test/helpers/fs').fileSystemModule);
jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);
jest.mock('@/lib/backup/backup-service', () => ({
    ...jest.requireActual('@/lib/backup/backup-service'),
    runRestore: jest.fn(),
    listBackups: jest.fn(async () => ['mera-backup-2026-12-01T10-00-00-000Z.bin']),
    verifyProviderAccess: jest.fn(async () => undefined),
}));
jest.mock('@/lib/backup/providers/icloud', () => ({
    icloudProvider: { id: 'icloud', isAvailable: jest.fn(async () => true) },
    isICloudSupported: () => true,
}));

import '@/lib/app-host';

import { act, renderHook } from '@testing-library/react-native';

import { useRestoreFlow } from '@/components/custom/backup/useRestoreFlow';
import * as appRestart from '@/lib/app-restart';
import { runBackgroundWake } from '@/lib/background/background-task';
import { runRestore } from '@/lib/backup/backup-service';
import { ensureBackupKey, getBackupKey } from '@/lib/backup/key-store';
import { icloudProvider } from '@/lib/backup/providers/icloud';
import { setSetting } from '@/lib/database/services/setting-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import * as scoringPipeline from '@/lib/services/scoring-pipeline';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { __resetMeraAiAccessForTests, meraAiAllowed } from '@/lib/subscription/ai-access-gate';
import { resetEntitlementSyncState, syncEntitlement } from '@/lib/subscription/entitlement-sync';
import { LAST_KNOWN_TIER_SETTING_KEY } from '@/lib/subscription/last-known-tier';
import { meraAiChoice } from '@/lib/subscription/mera-ai-choice';
import { inferenceQueue } from '@/lib/inference/InferenceQueue';
import { useModelLifecycle } from '@/lib/hooks/useModelLifecycle';
import { enqueueJob } from '@/lib/database/services/inference-job-service';
import { useAppStateStore } from '@/lib/stores/app-state-store';
import { turnMeraAiOn } from '@/lib/subscription/mera-ai-navigation';
import { fetchTrialOffer } from '@/lib/subscription/trial';
import {
    MERA_AI_OFF_KEY,
    TRIAL_ENDS_AT_KEY,
    getMeraAi,
    getPlanAi,
    hydrateMeraAi,
    resetMeraAi,
    setMeraAiOff,
} from '@/lib/subscription/use-mera-ai';
import {
    advanceUntilDone,
    defaultResponder,
    gatewayCalls,
    mockGateway,
    resetDatabase,
    server,
    setScenario,
} from '@/test/helpers';
import { placeDownloadedModel, resetFileSystem } from '@/test/helpers/fs';
import { decideCalls, installLlama } from '@/test/helpers/llama';
import { installOnDeviceLlm, onDeviceLlmCalls } from '@/test/helpers/on-device-llm';

import { resetNativeTasks } from '../background/native-fakes';
import { persistedSetting, seedUnscored, serveFresh, wakeCleanup, wakeWorld } from '../background/support';
import { exportDevice, importInto } from '../backup/support';
import { buildRunningPipeline, serveNew, settleMachine, startMachine } from '../feed-sync/machine/support';
import {
    cleanupFeedSync,
    resetFeedSyncMemory,
    resetScoringWorld,
    rowsById,
    scoredIds,
    seedInterest,
    tick,
    tickUntilScored,
} from '../feed-sync/steps/support';

jest.setTimeout(60_000);

// One fixed end for every billing answer: an end that moves on each read is re-read for ever.
const END_ISO = '2099-01-01T10:00:00.000Z';
const END = Date.parse(END_ISO);

const notifications = jest.requireMock('expo-notifications') as { scheduleNotificationAsync: jest.Mock };
// The setup's fake has no cancel; the real module does.
Object.assign(notifications, { cancelScheduledNotificationAsync: jest.fn(async () => undefined) });
const reminders = () =>
    notifications.scheduleNotificationAsync.mock.calls.filter((c) => c[0].identifier === 'trial-ending');

let readers = 0;
// Kev's call log outlives a test, so each one looks only at its own.
let decidesBefore = 0;
const decides = () => decideCalls().slice(decidesBefore);

/** A new process over the same database: everything held in memory is gone. */
function relaunch() {
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    meraAiChoice.read = false;
    resetEntitlementSyncState();
    __resetMeraAiAccessForTests();
}

/** Else the free days' "ends soon" notice would be missing for that reason alone. A new sign-in clears it. */
const remindersOn = () =>
    useUserStore.setState({ userPersona: { notificationsEnabled: true } as never, lastFetchedAt: Date.now() });

/** The server now answers every billing read with a trial running. */
const gift = () => setScenario({ trial: 'running', tier: 'individual', trialEndsAt: END });

const settle = async () => {
    for (let i = 0; i < 20; i++) {
        await jest.advanceTimersByTimeAsync(50);
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
};

const readBilling = async () => {
    await advanceUntilDone(syncEntitlement({ force: true }));
    await advanceUntilDone(fetchTrialOffer());
    await settle();
};

const openApp = async () => {
    await advanceUntilDone(hydrateMeraAi());
    await readBilling();
};

const sync = async () => {
    await advanceUntilDone(startMachine());
    for (let i = 0; i < 3; i++) await tick();
};

/** The reader with rows waiting for a score, who then switches Mera AI off. */
async function switchOffWithRowsWaiting(tier = 'none') {
    await seedInterest('I follow racing', ['formula 1']);
    await seedUnscored(3, { topic: 'formula 1' });
    // There is news to fetch: a sync with Mera AI on would send it, and the waiting rows with it.
    await serveNew(['early-0']);
    await setSetting(LAST_KNOWN_TIER_SETTING_KEY, tier);
    await setMeraAiOff(true);
}

const waiting = ['wait-0', 'wait-1', 'wait-2'];

const relevance = async () => {
    const rows = await rowsById();
    return waiting.map((id) => rows.get(id)?.relevance);
};

async function expectOff() {
    expect(getPlanAi()).toBe('on'); // the free days did land
    expect(getMeraAi()).toBe('off');
    expect(meraAiAllowed()).toBe(false);
    expect(await persistedSetting(MERA_AI_OFF_KEY)).toBe('1');
    expect(reminders()).toEqual([]);
}

async function expectNothingScored() {
    expect(gatewayCalls()).toEqual([]);
    expect(decides()).toEqual([]);
    expect(await relevance()).toEqual([0, 0, 0]); // unscored
}

async function tapOn() {
    expect(await advanceUntilDone(turnMeraAiOn())).toBe('on');
    await settle();
    expect(getMeraAi()).toBe('on');
    expect(await persistedSetting(MERA_AI_OFF_KEY)).toBeNull();
    expect(reminders().length).toBeGreaterThan(0);
}

async function expectScoredAfterTap() {
    await sync();
    // The waiting rows read as copies of one story: one is sent and the others take its score.
    await tickUntilScored(2);
    const allScored = async () => (await relevance()).every((r) => Number(r) > 0);
    for (let i = 0; i < 10 && !(await allScored()); i++) await tick();
    expect(scoredIds()).toContain('wait-0');
    expect(await allScored()).toBe(true);
}

beforeEach(async () => {
    resetNativeTasks();
    resetFeedSyncMemory();
    await resetScoringWorld();
    relaunch();
    meraAiChoice.read = true; // each test starts in an app already open
    resetFileSystem();
    useUserStore.setState({ userId: `reader-${++readers}` });
    remindersOn();
    decidesBefore = decideCalls().length;
    notifications.scheduleNotificationAsync.mockClear();
    // A sync the app code starts by itself is a real one.
    jest.spyOn(AppScheduler, 'trigger').mockImplementation(async (name: string) => {
        if (name === 'feed-sync') await startMachine();
        return 'ran' as never;
    });
});

afterEach(async () => {
    await settleMachine();
    await wakeCleanup();
    cleanupFeedSync();
    jest.restoreAllMocks();
    resetMeraAi();
});

describe('a reader who switched Mera AI off, then gets free days', () => {
    it('opening the app', async () => {
        await switchOffWithRowsWaiting();
        relaunch();
        gift();

        await openApp();
        await sync();

        expect(await persistedSetting(TRIAL_ENDS_AT_KEY)).toBe(END_ISO);
        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });

    it('a cold start on the stored free days, before billing answers', async () => {
        await switchOffWithRowsWaiting();
        gift();
        await openApp();
        relaunch();

        await advanceUntilDone(hydrateMeraAi());
        await sync();

        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });

    it('a cold start where billing and the stored choice load together', async () => {
        await switchOffWithRowsWaiting('individual');
        relaunch();
        gift();

        await advanceUntilDone(Promise.all([syncEntitlement({ force: true }), fetchTrialOffer(), hydrateMeraAi()]));
        await settle();
        await sync();

        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });

    it('with On this phone', async () => {
        installLlama([]);
        installOnDeviceLlm();
        placeDownloadedModel(RELEVANCE_MODEL.modelId);
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await switchOffWithRowsWaiting();
        relaunch();
        gift();

        await openApp();
        await sync();

        await expectOff();
        await expectNothingScored();
        expect(onDeviceLlmCalls()).toEqual([]);

        await tapOn();
        await sync();
        await settle();
        expect(decides().length).toBeGreaterThan(0);
        expect(gatewayCalls()).toEqual([]);
    });

    it('healing a lost start answer (running at the server, Free on this phone)', async () => {
        await switchOffWithRowsWaiting('none');
        relaunch();
        await advanceUntilDone(hydrateMeraAi());
        expect(getPlanAi()).toBe('off');
        gift();

        // Only the offer read: it is the one that notices and turns the plan on.
        await advanceUntilDone(fetchTrialOffer());
        await settle();
        expect(jest.mocked(AppScheduler.trigger).mock.calls.map((c) => c[0])).toContain('feed-sync');
        await sync();

        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });
});

describe('a background wake', () => {
    it('fetches and scores nothing', async () => {
        await wakeWorld();
        await serveFresh(2);
        await seedUnscored(3, { topic: 'formula 1' });
        await setMeraAiOff(true);
        gift();
        await openApp();
        relaunch();
        await wakeWorld();
        remindersOn();
        gift();

        await advanceUntilDone(runBackgroundWake());
        await settle();

        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });

    it('sends nothing for a scoring run that was still out when the reader switched off', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        await buildRunningPipeline(4);
        await setMeraAiOff(true);
        gift();
        await readBilling();
        const sent = gatewayCalls('job').length;
        // The next wake is a new process, and the jobs that were out have finished by then.
        scoringPipeline._resetForTests();
        relaunch();
        await wakeWorld();
        server.use(...mockGateway(defaultResponder, { pendingPolls: 0 })); // a finished job, not a pending one

        await advanceUntilDone(runBackgroundWake());
        await settle();

        expect(gatewayCalls('job').slice(sent).map((c) => c.callId)).toEqual([]);
        expect(getMeraAi()).toBe('off');
    });
});

describe('before the stored choice is read', () => {
    it('nothing is allowed, whatever billing says, and a reader with it on is allowed once it is', async () => {
        relaunch();
        useSubscriptionStore.setState({ serverTier: 'individual' });
        expect(meraAiAllowed()).toBe(false);
        await advanceUntilDone(hydrateMeraAi());
        expect(meraAiAllowed()).toBe(true);
    });

    it('a topic job left from the last launch waits for it', async () => {
        await enqueueJob('topic_gen', { factId: 'f1', statement: 'Follows racing' });
        await setMeraAiOff(true);
        relaunch();
        useSubscriptionStore.setState({ serverTier: 'individual' });
        const readAtStart: boolean[] = [];
        jest.spyOn(inferenceQueue, 'start').mockImplementation(async () => void readAtStart.push(meraAiChoice.read));
        useAppStateStore.getState().setAppInitialized(true);
        await renderHook(() => useModelLifecycle());
        await settle();
        useAppStateStore.getState().setAppInitialized(false);
        expect(readAtStart).toEqual([true]);
        expect(meraAiAllowed()).toBe(false);
    });
});

it('a sign-out while the choice is being read hands it to nobody', async () => {
    await setSetting(MERA_AI_OFF_KEY, '1');
    relaunch();
    const reading = hydrateMeraAi();
    // As the sign-out does it: the stores, then this.
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    await advanceUntilDone(reading);
    expect(useSubscriptionStore.getState().aiOff).toBe(false);
});

it('a background wake still asks for the reasons of a reader who has Mera AI on', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual' });
    await buildRunningPipeline(4);
    const sent = gatewayCalls('job').length;
    scoringPipeline._resetForTests();
    relaunch();
    await wakeWorld();
    await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'individual');
    server.use(...mockGateway(defaultResponder, { pendingPolls: 0 }));
    await advanceUntilDone(runBackgroundWake());
    await settle();
    expect(gatewayCalls('job').length).toBeGreaterThan(sent);
});

describe('a restored backup', () => {
    /** The old phone's backup, taken with Mera AI off, and then a phone with nothing on it. */
    async function backedUpOff() {
        await switchOffWithRowsWaiting();
        const key = await ensureBackupKey().then(getBackupKey);
        const { blob } = await exportDevice({ key: key! });
        await resetDatabase();
        relaunch();
        await setSetting('cached_user_id', 'fixture-user');
        jest.mocked(runRestore).mockImplementation(async () => importInto(blob, { key: key! }));
    }

    const restore = async () => {
        const { result } = await renderHook(() =>
            useRestoreFlow({
                reachProvider: async () => icloudProvider,
                setBusy: () => {},
                fail: (err) => {
                    throw err;
                },
                trustStoredKey: true,
                onNoRestart: () => {},
            }),
        );
        await act(async () => {
            await advanceUntilDone(result.current.lookForBackup('icloud'));
        });
        await settle();
        expect(result.current.rstep).toBe('idle');
    };

    it('then the reload', async () => {
        await backedUpOff();
        jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(true);
        jest.spyOn(appRestart, 'requestRestart').mockResolvedValue(undefined as never);
        const { result } = await renderHook(() =>
            useRestoreFlow({ reachProvider: async () => icloudProvider, setBusy: () => {}, fail: () => {}, trustStoredKey: true }),
        );
        await act(async () => {
            await advanceUntilDone(result.current.lookForBackup('icloud'));
        });
        relaunch();
        await serveNew(['early-0']);
        await seedUnscored(3, { topic: 'formula 1' });
        gift();

        await openApp();
        await sync();

        await expectOff();
        await expectNothingScored();

        await tapOn();
        await expectScoredAfterTap();
    });

    it('with the reload refused, on a phone already on its free days', async () => {
        await backedUpOff();
        gift();
        await openApp();
        expect(getMeraAi()).toBe('on');
        notifications.scheduleNotificationAsync.mockClear();
        // Refused: the app left the screen, a model download or a reply holds the restart, and so on.
        jest.spyOn(appRestart, 'restartWouldReload').mockReturnValue(false);
        await serveNew(['r0', 'r1']);

        await restore();

        expect(await persistedSetting(MERA_AI_OFF_KEY)).toBe('1'); // the backup did bring the choice
        expect(getMeraAi()).toBe('off');
        expect(meraAiAllowed()).toBe(false);
        expect(gatewayCalls()).toEqual([]);
    });
});
