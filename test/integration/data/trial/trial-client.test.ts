// The trial client against the mock backend: the quiet offer read and its mirror, startTrial's four
// answers, what a start leaves behind (tier, JWT cache, reminder), and the blocked-entry routes.
// Real Apollo client over MSW, in-memory DB, real stores. Faked at the edge: the notification
// module (the setup's native fake) and the router.
import { router } from 'expo-router';
import { getSetting } from '@/lib/database/services/setting-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetEntitlementSyncState } from '@/lib/subscription/entitlement-sync';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { PAYWALL_ROUTE, routeBlockedEntry, openForYouProfileWithAddFact } from '@/lib/subscription/mera-ai-navigation';
import { fetchTrialOffer, scheduleTrialNotice, startTrial, TRIAL_NOTICE_ID } from '@/lib/subscription/trial';
import { TRIAL_ENDS_AT_KEY, TRIAL_OFFER_KEY, getMeraAi } from '@/lib/subscription/use-mera-ai';
import { consumePendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { clearAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { http, HttpResponse, server, setScenario, signInFixtureAccount } from '@/test/helpers';

const notifications = jest.requireMock('expo-notifications') as { scheduleNotificationAsync: jest.Mock };
// The setup's fake has no cancel; the real module does.
Object.assign(notifications, { cancelScheduledNotificationAsync: jest.fn(() => Promise.resolve()) });

beforeEach(async () => {
    useSubscriptionStore.getState().reset();
    resetEntitlementSyncState();
    resetPendingPage();
    clearAppSheet();
    notifications.scheduleNotificationAsync.mockClear();
    await signInFixtureAccount();
});

describe('fetchTrialOffer', () => {
    it('mirrors an eligible offer into the store and the row', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        const offer = await fetchTrialOffer();
        expect(offer).toEqual({ eligible: true, days: 30, endsAt: null });
        expect(useSubscriptionStore.getState().trialOffer).toEqual(offer);
        expect(JSON.parse((await getSetting(TRIAL_OFFER_KEY)) ?? 'null')).toEqual(offer);
    });

    it('answers null while enforcement is off, and keeps no end date', async () => {
        setScenario({ trial: 'off' });
        expect(await fetchTrialOffer()).toBeNull();
        expect(useSubscriptionStore.getState().trialEndsAt).toBeNull();
    });
});

describe('startTrial', () => {
    it('started: Mera AI turns on, the end is stored and the reminder is scheduled', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        expect(await startTrial()).toBe('started');
        expect(useSubscriptionStore.getState().serverTier).toBe('individual');
        expect(getMeraAi()).toBe('on');
        await new Promise((r) => setTimeout(r, 200));
        expect(await getSetting(TRIAL_ENDS_AT_KEY)).toBeTruthy();
        const call = notifications.scheduleNotificationAsync.mock.calls.at(-1)?.[0];
        expect(call.identifier).toBe(TRIAL_NOTICE_ID);
        expect(call.content.data).toEqual({ type: 'trial-ending' });
    });

    it('used: stays not eligible after a later billing read, and blocked entries go to the paywall', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        await fetchTrialOffer();
        setScenario({ trial: 'used', tier: 'none' });
        expect(await startTrial()).toBe('used');
        expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(false);
        setScenario({ trial: 'eligible', tier: 'none' });
        await fetchTrialOffer();
        expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(false);
        (router.push as jest.Mock).mockClear();
        routeBlockedEntry('chat');
        expect(router.push).toHaveBeenCalledWith(PAYWALL_ROUTE);
    });

    it('started: triggers a feed sync', async () => {
        const trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);
        setScenario({ trial: 'eligible', tier: 'none' });
        expect(await startTrial()).toBe('started');
        expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });
        trigger.mockRestore();
    });

    it('failed on a 404 (enforcement off)', async () => {
        setScenario({ trial: 'off' });
        expect(await startTrial()).toBe('failed');
    });

    it('offline when the request never answers', async () => {
        setScenario({ trial: 'eligible' });
        server.use(http.post('*/api/auth/trial/start', () => HttpResponse.error()));
        expect(await startTrial()).toBe('offline');
    });
});

describe('scheduleTrialNotice', () => {
    it('schedules 3 days before the end, and nothing for a near, past or missing end', async () => {
        const now = Date.UTC(2026, 11, 20);
        await scheduleTrialNotice(new Date(now + 10 * 86_400_000).toISOString(), now);
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
        const when = notifications.scheduleNotificationAsync.mock.calls[0][0].trigger.date as Date;
        expect(when.getTime()).toBe(now + 7 * 86_400_000);
        for (const end of [new Date(now + 86_400_000).toISOString(), new Date(now - 1).toISOString(), null]) {
            await scheduleTrialNotice(end, now);
        }
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });
});

describe('blocked entries', () => {
    it('trial eligible: switch to the For You Feed page, no paywall', () => {
        useSubscriptionStore.setState({ trialOffer: { eligible: true, days: 30, endsAt: null } });
        routeBlockedEntry('chat');
        expect(consumePendingPage('feed')?.page).toBe('feed');
        expect(router.push).not.toHaveBeenCalled();
    });

    it('trial used: the RevenueCat paywall through Manage plan', () => {
        useSubscriptionStore.setState({ trialOffer: { eligible: false, days: 30, endsAt: null } });
        routeBlockedEntry('chat');
        expect(router.push).toHaveBeenCalledWith('/logged-in/preferences/manage-subscription?plans=1');
    });

    it('after a start: the Profile page, then the Add a fact sheet', () => {
        openForYouProfileWithAddFact();
        expect(consumePendingPage('feed')?.page).toBe('profile');
        expect(useAppSheet.getState().sheet).toEqual({ kind: 'fact' });
    });
});
