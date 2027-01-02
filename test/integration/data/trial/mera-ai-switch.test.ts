// The reader's own Mera AI switch: off wins over every plan and free days, survives a restart, and only
// the reader's own actions turn it back on. Real stores, in-memory DB, real Apollo client over MSW, the
// app's registered host. Faked at the edge: notifications, the router, the paywall SDK, the scheduler.
import { renderHook } from '@testing-library/react-native';
import { router } from 'expo-router';
import RevenueCatUI from 'react-native-purchases-ui';

import { useManageSubscription } from '@/components/custom/config-mera/useManageSubscription';
import { __resetAppRestartForTests } from '@/lib/app-restart';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { __resetMeraAiAccessForTests, meraAiAllowed } from '@/lib/subscription/ai-access-gate';
import { platform } from '@/lib/platform';
import { meraAiChoice } from '@/lib/subscription/mera-ai-choice';
import { resetEntitlementSyncState } from '@/lib/subscription/entitlement-sync';
import { LAST_KNOWN_TIER_SETTING_KEY } from '@/lib/subscription/last-known-tier';
import { PAYWALL_ROUTE, turnMeraAiOn } from '@/lib/subscription/mera-ai-navigation';
import { fetchTrialOffer, scheduleTrialNotice, startTrial } from '@/lib/subscription/trial';
import {
    MERA_AI_OFF_KEY,
    TRIAL_ENDS_AT_KEY,
    getMeraAi,
    getPlanAi,
    hydrateMeraAi,
    resetMeraAi,
    setMeraAiOff,
    useMeraAi,
    useMeraAiOff,
} from '@/lib/subscription/use-mera-ai';
import { advanceUntilDone, http, HttpResponse, server, setScenario, signInFixtureAccount, useFakeClock } from '@/test/helpers';
import '@/lib/app-host';

const notifications = jest.requireMock('expo-notifications') as { scheduleNotificationAsync: jest.Mock };
const cancel = jest.fn(() => Promise.resolve());
// The setup's fake has no cancel; the real module does.
Object.assign(notifications, { cancelScheduledNotificationAsync: cancel });

const presentPaywall = RevenueCatUI.presentPaywall as unknown as jest.Mock;
const in10Days = () => new Date(Date.now() + 10 * 86_400_000).toISOString();
const settle = () => new Promise((r) => setTimeout(r, 200));
const off = () => useSubscriptionStore.getState().aiOff;

let trigger: jest.SpyInstance;

beforeEach(async () => {
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    resetEntitlementSyncState();
    __resetMeraAiAccessForTests();
    __resetAppRestartForTests();
    notifications.scheduleNotificationAsync.mockClear();
    cancel.mockClear();
    (router.push as jest.Mock).mockClear();
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('busy' as never);
    await signInFixtureAccount();
});
afterEach(async () => {
    await settle();
    trigger.mockRestore();
    resetMeraAi();
});

const syncs = () => trigger.mock.calls.filter((c) => c[0] === 'feed-sync').length;

describe('the switch', () => {
    it('the package is told of the reader\'s own switch, never of the plan, and an unread switch counts as off', async () => {
        const switchedOff = () => platform('test').meraAiSwitchedOff!();
        for (const serverTier of ['none', 'individual']) {
            useSubscriptionStore.setState({ serverTier });
            expect(switchedOff()).toBe(false);
        }
        await setMeraAiOff(true);
        expect(switchedOff()).toBe(true);
        await setMeraAiOff(false);
        expect(switchedOff()).toBe(false);
        meraAiChoice.read = false;
        expect(switchedOff()).toBe(true);
        meraAiChoice.read = true;
    });

    it('off refuses Mera AI on any plan, keeps the plan, stores the row and drops the reminder', async () => {
        useSubscriptionStore.setState({ serverTier: 'professional', tier: 'professional', trialEndsAt: in10Days() });
        expect(meraAiAllowed()).toBe(true);
        const ai = await renderHook(() => [useMeraAi(), useMeraAiOff()]);

        await setMeraAiOff(true);
        await ai.rerender({});

        expect(getMeraAi()).toBe('off');
        expect(ai.result.current).toEqual(['off', true]);
        expect(getPlanAi()).toBe('on');
        expect(meraAiAllowed()).toBe(false);
        expect(await getSetting(MERA_AI_OFF_KEY)).toBe('1');
        expect(cancel).toHaveBeenCalled();
        expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
        expect(syncs()).toBe(0);
    });

    it('back on removes the row, schedules the reminder again and syncs the feed', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual', trialEndsAt: in10Days() });
        await setMeraAiOff(true);
        await setMeraAiOff(false);

        expect(getMeraAi()).toBe('on');
        expect(await getSetting(MERA_AI_OFF_KEY)).toBeNull();
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
        expect(syncs()).toBe(1);
    });

    it('a cold start reads the row with the tier, and a wipe forgets it', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'individual');
        await setSetting(MERA_AI_OFF_KEY, '1');
        const seen: unknown[] = [];
        const stop = useSubscriptionStore.subscribe((s) => seen.push([s.lastKnownTier, s.aiOff]));
        await hydrateMeraAi();
        stop();
        expect(seen).not.toContainEqual(['individual', false]);
        expect(getMeraAi()).toBe('off');

        useSubscriptionStore.getState().reset();
        expect(off()).toBe(false);
    });

    it('no reminder when billing answers before the stored choice is loaded', async () => {
        await setSetting(MERA_AI_OFF_KEY, '1');
        await scheduleTrialNotice(in10Days());
        expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('free days that arrive by themselves leave it off', async () => {
        await setMeraAiOff(true);
        // This phone says Free, so the offer read heals the plan by itself.
        useSubscriptionStore.setState({ serverTier: 'none' });
        setScenario({ trial: 'running', tier: 'individual', trialEndsAt: Date.now() + 10 * 86_400_000 });
        await fetchTrialOffer();
        await settle();
        expect(useSubscriptionStore.getState().serverTier).toBe('individual');
        expect(getMeraAi()).toBe('off');
        expect(off()).toBe(true);
        expect(await getSetting(TRIAL_ENDS_AT_KEY)).toBeTruthy();
        expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });
});

describe('what turns it on again', () => {
    beforeEach(async () => {
        await setMeraAiOff(true);
    });

    it('a start the server accepts', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        expect(await startTrial()).toBe('started');
        await settle();
        expect(getMeraAi()).toBe('on');
        expect(await getSetting(MERA_AI_OFF_KEY)).toBeNull();
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalled();
    });

    it('a failed start keeps the choice', async () => {
        useSubscriptionStore.setState({ serverTier: 'none', trialOffer: { eligible: true, days: 30, endsAt: null } });
        server.use(http.post('*/api/auth/trial/start', () => HttpResponse.json({ message: 'no' }, { status: 500 })));
        expect(await turnMeraAiOn()).toBe('failed');
        expect(off()).toBe(true);
    });

    it('turnMeraAiOn: a plan turns on at once', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        expect(await turnMeraAiOn()).toBe('on');
        expect(getMeraAi()).toBe('on');
        expect(router.push).not.toHaveBeenCalled();
    });

    it('turnMeraAiOn: free days on offer are started', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        useSubscriptionStore.setState({ serverTier: 'none', trialOffer: { eligible: true, days: 30, endsAt: null } });
        expect(await turnMeraAiOn()).toBe('started');
        expect(getMeraAi()).toBe('on');
        expect(router.push).not.toHaveBeenCalled();
    });

    it('turnMeraAiOn: nothing on offer opens the plans and keeps the choice', async () => {
        useSubscriptionStore.setState({ serverTier: 'none', trialOffer: { eligible: false, days: 30, endsAt: null } });
        expect(await turnMeraAiOn()).toBe('plans');
        expect(router.push).toHaveBeenCalledWith(PAYWALL_ROUTE);
        expect(off()).toBe(true);
    });

    it.each([
        ['PURCHASED', false],
        ['RESTORED', false],
        ['CANCELLED', true],
    ])('the paywall closing with %s', async (result, stays) => {
        useFakeClock(Date.now(), { advanceTimers: true });
        setScenario({ tier: 'individual' });
        presentPaywall.mockResolvedValueOnce(result);
        const hook = await renderHook(() => useManageSubscription());
        await advanceUntilDone(hook.result.current.handleViewPlans());
        await jest.advanceTimersByTimeAsync(200);
        expect(off()).toBe(stays);
    });
});
