// The trial client against the mock backend: the quiet offer read and its mirror, startTrial's four
// answers, what a start leaves behind (tier, JWT cache, reminder), and the blocked-entry routes.
// Real Apollo client over MSW, in-memory DB, real stores. Faked at the edge: the notification
// module (the setup's native fake) and the router.
import { router } from 'expo-router';
import { waitFor } from '@testing-library/react-native';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { resetEntitlementSyncState, syncEntitlement } from '@/lib/subscription/entitlement-sync';
import * as countryFact from '@/lib/subscription/ensure-country-fact';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { PAYWALL_ROUTE, routeBlockedEntry, openForYouProfileWithAddFact } from '@/lib/subscription/mera-ai-navigation';
import {
    DEVICE_TOKEN_TIMEOUT_MS,
    fetchTrialOffer,
    scheduleTrialNotice,
    startTrial,
    TRIAL_CHECK_TIMEOUT_MS,
    TRIAL_NOTICE_ID,
    TRIAL_START_TIMEOUT_MS,
} from '@/lib/subscription/trial';
import { TRIAL_ENDS_AT_KEY, TRIAL_OFFER_KEY, TRIAL_USED_KEY, getMeraAi, hydrateMeraAi, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { consumePendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { clearAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { advanceUntilDone, graphql, http, HttpResponse, server, setScenario, signInFixtureAccount, useFakeClock } from '@/test/helpers';

const mockDeviceCheckToken = jest.fn(async (): Promise<string | null> => null);
jest.mock('@/modules/mera-device-attest', () => ({
    ...jest.requireActual('@/modules/mera-device-attest'),
    deviceCheckToken: () => mockDeviceCheckToken(),
}));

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

describe('the phone is asked before an offer is shown', () => {
    let checks: unknown[] = [];
    let account = 0;
    /** The server's answer for this phone; the default is a phone that had a trial. */
    const answer = (reply: () => Response | Promise<Response> = () => HttpResponse.json({ eligible: false })) =>
        server.use(
            http.post('*/api/auth/trial/check', async ({ request }) => {
                checks.push(await request.json());
                return reply();
            }),
        );
    const eligible = () => useSubscriptionStore.getState().trialOffer?.eligible;

    beforeEach(() => {
        checks = [];
        resetMeraAi();
        // One check per account per launch, so each test is another account.
        useUserStore.setState({ userId: `check-user-${++account}` });
        setScenario({ trial: 'eligible', tier: 'none' });
        mockDeviceCheckToken.mockResolvedValue('token');
    });
    afterEach(() => {
        resetMeraAi();
        useUserStore.setState({ userId: null });
        mockDeviceCheckToken.mockReset().mockResolvedValue(null);
    });

    it('a phone that had one never sees the offer, and the refusal is remembered', async () => {
        answer();
        const seen: unknown[] = [];
        const off = useSubscriptionStore.subscribe((s) => seen.push(s.trialOffer?.eligible));
        expect((await fetchTrialOffer())?.eligible).toBe(false);
        off();
        expect(seen).not.toContain(true);
        expect(checks).toEqual([{ deviceCheckToken: 'token' }]);
        expect(await getSetting(TRIAL_USED_KEY)).toBeTruthy();

        // The next launch, as another process would see it: the row answers, nobody is asked.
        useSubscriptionStore.getState().reset();
        resetMeraAi();
        useUserStore.setState({ userId: `check-user-${++account}` });
        await fetchTrialOffer();
        expect(eligible()).toBe(false);
        expect(checks).toHaveLength(1);
    });

    it('asks once for overlapping and later reads, and not again once the offer is shown', async () => {
        answer(() => HttpResponse.json({ eligible: true }));
        await Promise.all([fetchTrialOffer(), fetchTrialOffer(), fetchTrialOffer()]);
        await fetchTrialOffer();
        expect(eligible()).toBe(true);
        expect(checks).toHaveLength(1);

        useSubscriptionStore.getState().reset();
        resetMeraAi();
        useUserStore.setState({ userId: `check-user-${++account}` });
        await fetchTrialOffer();
        expect(eligible()).toBe(true);
        expect(checks).toHaveLength(1);
    });

    it.each(['running', 'used', 'off'] as const)('does not ask while the account itself has no offer (%s)', async (trial) => {
        answer();
        setScenario({ trial, tier: trial === 'running' ? 'individual' : 'none' });
        await fetchTrialOffer();
        expect(checks).toHaveLength(0);
        expect(eligible()).not.toBe(true);
    });

    it('shows the offer when the phone has no token, without a call', async () => {
        answer();
        mockDeviceCheckToken.mockResolvedValue(null);
        expect((await fetchTrialOffer())?.eligible).toBe(true);
        expect(checks).toHaveLength(0);
    });

    it.each([
        ['an older server', () => HttpResponse.json({}, { status: 404 })],
        ['a server error', () => HttpResponse.json({}, { status: 500 })],
        ['no network', () => HttpResponse.error()],
    ])('shows the offer on %s', async (_name, reply) => {
        answer(reply);
        expect((await fetchTrialOffer())?.eligible).toBe(true);
        expect(eligible()).toBe(true);
        expect(await getSetting(TRIAL_USED_KEY)).toBeFalsy();
    });

    it('shows the offer when no answer comes in time', async () => {
        answer(() => new Promise<Response>(() => undefined));
        const from = Date.now();
        expect((await fetchTrialOffer())?.eligible).toBe(true);
        expect(Date.now() - from).toBeLessThan(TRIAL_CHECK_TIMEOUT_MS + 1500);
    }, 15_000);
});

describe('a late answer', () => {
    type Reply = () => Response;
    const offer = (eligible: boolean): Reply => () =>
        HttpResponse.json({
            data: {
                userBilling: {
                    __typename: 'UserBilling',
                    entitlementExpiresAt: null,
                    trialOffer: { __typename: 'TrialOffer', eligible, days: 30, endsAt: null },
                },
            },
        });
    const fail: Reply = () => HttpResponse.json({ errors: [{ message: 'boom' }] });
    /** The next offer read stays out until the test answers it (identical reads in flight share one request). */
    const holdRead = () => {
        let answer!: (reply: Reply) => void;
        const reached = new Promise<void>((asked) =>
            server.use(
                graphql.query('GetTrialOffer', () => {
                    asked();
                    return new Promise<Response>((resolve) => (answer = (r) => resolve(r())));
                }),
            ),
        );
        return { reached, answer: (reply: Reply) => answer(reply) };
    };
    /** A read whose server answer is in, and which now waits on the phone check. */
    const readWaitingOnPhone = async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        mockDeviceCheckToken.mockResolvedValue('token');
        let pass!: () => void;
        const asked = new Promise<void>((reached) =>
            server.use(
                http.post('*/api/auth/trial/check', () => {
                    reached();
                    return new Promise<Response>((resolve) => (pass = () => resolve(HttpResponse.json({ eligible: true }))));
                }),
            ),
        );
        const read = fetchTrialOffer();
        await asked;
        return { read, pass: () => pass() };
    };
    /** As sign-out does it: the user id changes first, then the store is reset. */
    const switchAccount = () => {
        useUserStore.setState({ userId: 'the-next-account' });
        useSubscriptionStore.getState().reset();
        resetMeraAi();
    };
    const state = () => useSubscriptionStore.getState();

    let account = 0;
    beforeEach(async () => {
        resetMeraAi();
        // One phone check per account per launch, so each test is another account.
        useUserStore.setState({ userId: `late-user-${++account}` });
        await deleteSetting(TRIAL_OFFER_KEY);
        await deleteSetting(TRIAL_USED_KEY);
    });
    afterEach(() => {
        resetMeraAi();
        useUserStore.setState({ userId: null });
        mockDeviceCheckToken.mockReset().mockResolvedValue(null);
    });

    it('is dropped when the account changed during the read', async () => {
        const held = holdRead();
        const read = fetchTrialOffer();
        await held.reached;
        switchAccount();
        held.answer(offer(true));
        expect(await read).toBeNull();
        expect(state().trialOffer).toBeNull();
        expect(await getSetting(TRIAL_OFFER_KEY)).toBeFalsy();
    });

    it('a refusal is dropped when the account changed during the phone check', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        mockDeviceCheckToken.mockResolvedValue('token');
        server.use(
            http.post('*/api/auth/trial/check', () => {
                switchAccount();
                return HttpResponse.json({ eligible: false });
            }),
        );
        expect(await fetchTrialOffer()).toBeNull();
        expect(state().trialUsedAt).toBeNull();
        expect(state().trialOffer).toBeNull();
        expect(await getSetting(TRIAL_USED_KEY)).toBeFalsy();
    });

    it.each([
        ['used', { result: 'used' }],
        ['started', { result: 'started', endsAt: '2027-01-21T00:00:00.000Z' }],
    ])('a "%s" start answer writes nothing into the next account', async (_name, body) => {
        server.use(
            http.post('*/api/auth/trial/start', () => {
                switchAccount();
                return HttpResponse.json(body);
            }),
        );
        expect(await startTrial()).toBe('failed');
        expect(state().trialUsedAt).toBeNull();
        expect(state().trialOffer).toBeNull();
        expect(state().trialEndsAt).toBeNull();
    });

    it('an older read lands when the newer one fails', async () => {
        const older = await readWaitingOnPhone();
        server.use(graphql.query('GetTrialOffer', fail));
        expect(await fetchTrialOffer()).toBeNull();
        older.pass();
        await older.read;
        expect(state().trialOffer?.eligible).toBe(true);
    });

    it('an older slow success never overwrites a newer one', async () => {
        const older = await readWaitingOnPhone();
        server.use(graphql.query('GetTrialOffer', offer(false)));
        await fetchTrialOffer();
        older.pass();
        await older.read;
        expect(state().trialOffer?.eligible).toBe(false);
    });

    it('a trial start beats a read that left before it', async () => {
        setScenario({ trial: 'used', tier: 'none' });
        const held = holdRead();
        const read = fetchTrialOffer();
        await held.reached;
        expect(await startTrial()).toBe('used');
        // Without the sticky refusal, so only the order can keep the read out.
        useSubscriptionStore.setState({ trialUsedAt: null });
        held.answer(offer(true));
        await read;
        expect(state().trialOffer?.eligible).toBe(false);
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

    it('sends a fresh device token for each of the two calls the server makes, and none without one', async () => {
        const bodies: unknown[] = [];
        server.use(
            http.post('*/api/auth/trial/start', async ({ request }) => {
                bodies.push(await request.json());
                return HttpResponse.json({ result: 'used', usedBy: 'phone' });
            }),
        );
        mockDeviceCheckToken.mockResolvedValueOnce('token-1').mockResolvedValueOnce('token-2');
        expect(await startTrial()).toBe('used');
        expect(await startTrial()).toBe('used');
        expect(bodies).toEqual([
            { platform: 'ios', deviceCheckToken: 'token-1', deviceCheckUpdateToken: 'token-2' },
            { platform: 'ios' },
        ]);
    });

    describe('nothing that hangs holds the start open', () => {
        const never = () => new Promise<never>(() => undefined);
        const bodies: unknown[] = [];
        beforeEach(() => {
            bodies.length = 0;
            // The sync a start sets off would run on under the fake clock and hold the database.
            jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);
            useFakeClock(Date.UTC(2026, 11, 24));
            setScenario({ trial: 'eligible', tier: 'none' });
            server.use(
                http.post('*/api/auth/trial/start', async ({ request }) => {
                    bodies.push(await request.json());
                    setScenario({ trial: 'running', tier: 'individual' });
                    return HttpResponse.json({ result: 'started', endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString() });
                }),
            );
        });
        afterEach(async () => {
            await jest.advanceTimersByTimeAsync(200);
            jest.mocked(AppScheduler.trigger).mockRestore();
            mockDeviceCheckToken.mockReset().mockResolvedValue(null);
        });
        /** Runs one start on the fake clock: its answer and how long the reader waited. */
        const timedStart = async () => {
            const from = Date.now();
            const result = await advanceUntilDone(startTrial());
            return { result, waited: Date.now() - from };
        };

        it.each([
            ['the first token call', () => mockDeviceCheckToken.mockImplementation(never), { platform: 'ios' }],
            [
                'the second token call',
                () => mockDeviceCheckToken.mockResolvedValueOnce('token-1').mockImplementation(never),
                { platform: 'ios', deviceCheckToken: 'token-1' },
            ],
        ])('%s never answers: it counts as no token, and the trial starts once', async (_name, hang, body) => {
            hang();
            const { result, waited } = await timedStart();
            expect(result).toBe('started');
            expect(bodies).toEqual([body]);
            expect(waited).toBeLessThan(DEVICE_TOKEN_TIMEOUT_MS + 2_000);
        });

        it('the plan read never answers: the start still ends as started', async () => {
            const held: (() => void)[] = [];
            server.use(graphql.operation(() => new Promise<Response>((r) => held.push(() => r(HttpResponse.json({ data: {} }))))));
            const { result, waited } = await timedStart();
            // Released: a later identical read would share the open request.
            held.forEach((answer) => answer());
            expect(result).toBe('started');
            expect(bodies).toHaveLength(1);
            expect(waited).toBeLessThan(TRIAL_START_TIMEOUT_MS + 2_000);
        });
    });

    describe('a refusal is remembered for 30 days', () => {
        const DAY = 86_400_000;
        /** A cold start: the store is empty, the rows are what the last run left. */
        const coldStart = async () => {
            useSubscriptionStore.getState().reset();
            resetMeraAi();
            await hydrateMeraAi();
        };
        afterEach(() => resetMeraAi());

        it('survives a restart, also over an offer read that landed first', async () => {
            setScenario({ trial: 'used', tier: 'none' });
            expect(await startTrial()).toBe('used');
            const at = Date.parse((await getSetting(TRIAL_USED_KEY)) ?? '');
            expect(Math.abs(Date.now() - at)).toBeLessThan(60_000);

            await coldStart();
            expect(useSubscriptionStore.getState().trialUsedAt).toBe(new Date(at).toISOString());
            expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(false);

            useSubscriptionStore.getState().reset();
            resetMeraAi();
            useSubscriptionStore.setState({ trialOffer: { eligible: true, days: 30, endsAt: null } });
            await hydrateMeraAi();
            expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(false);
        });

        it.each([
            ['31 days old', () => new Date(Date.now() - 31 * DAY).toISOString()],
            ['the undated row 1.4.1 wrote', () => '1'],
        ])('is forgotten when %s, so the server is asked again', async (_name, row) => {
            await setSetting(TRIAL_USED_KEY, row());
            await coldStart();
            expect(useSubscriptionStore.getState().trialUsedAt).toBeNull();
            setScenario({ trial: 'eligible', tier: 'none' });
            await fetchTrialOffer();
            expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(true);
        });
    });

    it('started: triggers a feed sync', async () => {
        const trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);
        setScenario({ trial: 'eligible', tier: 'none' });
        expect(await startTrial()).toBe('started');
        await waitFor(() => expect(trigger).toHaveBeenCalled());
        expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });
        trigger.mockRestore();
    });

    it('failed on a 404 (enforcement off)', async () => {
        setScenario({ trial: 'off' });
        expect(await startTrial()).toBe('failed');
    });

    it('two taps while one start is out share it', async () => {
        setScenario({ trial: 'eligible', tier: 'none' });
        const bodies: unknown[] = [];
        server.use(
            http.post('*/api/auth/trial/start', async () => {
                bodies.push(1);
                return HttpResponse.json({ result: 'used' });
            }),
        );
        expect(await Promise.all([startTrial(), startTrial()])).toEqual(['used', 'used']);
        expect(bodies).toHaveLength(1);
    });

    it('offline at once without a connection, and nothing is asked', async () => {
        const asked = jest.fn();
        server.use(http.post('*/api/auth/trial/start', () => (asked(), HttpResponse.json({ result: 'used' }))));
        useNetworkStore.setState({ isConnected: false });
        expect(await startTrial()).toBe('offline');
        useNetworkStore.setState({ isConnected: true });
        expect(asked).not.toHaveBeenCalled();
    });

    describe('one limit for the whole start', () => {
        let answer: () => void;
        const starts = jest.fn();
        beforeEach(() => {
            starts.mockClear();
            jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);
            useFakeClock(Date.UTC(2026, 11, 24));
            setScenario({ trial: 'eligible', tier: 'none' });
            server.use(
                http.post('*/api/auth/trial/start', async () => {
                    starts();
                    await new Promise<void>((resolve) => (answer = resolve));
                    setScenario({ trial: 'running', tier: 'individual' });
                    return HttpResponse.json({ result: 'started', endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString() });
                }),
            );
        });
        afterEach(async () => {
            await jest.advanceTimersByTimeAsync(200);
            jest.mocked(AppScheduler.trigger).mockRestore();
            mockDeviceCheckToken.mockReset().mockResolvedValue(null);
        });

        it('slow phone tokens and a slow request together end at 10 s, and a late success counts', async () => {
            mockDeviceCheckToken.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve('t'), 4_000)));
            const from = Date.now();
            expect(await advanceUntilDone(startTrial())).toBe('offline');
            expect(Date.now() - from).toBeLessThan(TRIAL_START_TIMEOUT_MS + 500);
            answer();
            await jest.advanceTimersByTimeAsync(1_000);
            expect(getMeraAi()).toBe('on');
            expect(starts).toHaveBeenCalledTimes(1);
        });

        it('a Try after the limit sends a new request, not the hung one', async () => {
            expect(await advanceUntilDone(startTrial())).toBe('offline');
            server.use(http.post('*/api/auth/trial/start', () => (starts(), HttpResponse.json({ result: 'started', endsAt: new Date(Date.now() + 86_400_000 * 30).toISOString() }))));
            expect(await advanceUntilDone(startTrial())).toBe('started');
            expect(starts).toHaveBeenCalledTimes(2);
            answer();
        });
    });

    it('offline when the request never answers', async () => {
        setScenario({ trial: 'eligible' });
        server.use(http.post('*/api/auth/trial/start', () => HttpResponse.error()));
        expect(await startTrial()).toBe('offline');
    });
});

describe('a trial the server started stays visible', () => {
    let trigger: jest.SpyInstance;
    beforeEach(() => {
        trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);
        useSubscriptionStore.setState({ serverTier: 'none' });
        setScenario({ trial: 'eligible', tier: 'none' });
    });
    afterEach(() => trigger.mockRestore());

    it('when the answer to the start is lost', async () => {
        server.use(
            http.post('*/api/auth/trial/start', () => {
                setScenario({ trial: 'running', tier: 'individual' });
                return HttpResponse.error();
            }),
        );
        expect(await startTrial()).toBe('offline');
        await waitFor(() => expect(getMeraAi()).toBe('on'));
        await waitFor(() => expect(trigger).toHaveBeenCalledTimes(1));
    });

    it('when an offer read shows it running while the plan says off', async () => {
        setScenario({ trial: 'running', tier: 'individual' });
        await fetchTrialOffer();
        expect(getMeraAi()).toBe('on');
        await waitFor(() => expect(trigger).toHaveBeenCalledTimes(1));
    });

    it('only once when billing still says Free, as when the phone clock runs behind at the end', async () => {
        // One stored end date, as the server has: the mock would otherwise answer a new one each time.
        setScenario({ trial: 'running', trialEndsAt: Date.now() + 86_400_000 * 20, tier: 'none' });
        // The billing read asks for the offer again. Capped, so a loop ends the test and not the machine.
        trigger.mockImplementation(async () => {
            if (trigger.mock.calls.length > 3) setScenario({ trial: 'used', tier: 'none' });
        });
        await fetchTrialOffer();
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await fetchTrialOffer();
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(trigger).toHaveBeenCalledTimes(1);
        expect(useSubscriptionStore.getState().serverTier).toBe('none');
    });

    it('writes home through the one queue setup uses, never beside it', async () => {
        const ensure = jest.spyOn(countryFact, 'ensureCountryFact');
        expect(await startTrial()).toBe('started');
        await waitFor(() => expect(ensure).toHaveBeenCalled());
        ensure.mockRestore();
    });

    it('writes home before the billing read, so a slow read cannot bring a removed home back', async () => {
        const ensure = jest.spyOn(countryFact, 'ensureCountryFact');
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => (release = resolve));
        server.use(
            graphql.operation(async ({ operationName }) => {
                if (operationName.startsWith('GetUserBilling')) await held;
                return undefined;
            }),
        );
        expect(await startTrial()).toBe('started');
        await waitFor(() => expect(ensure).toHaveBeenCalledTimes(1));
        release();
        ensure.mockRestore();
    });

    it('a billing read from before the start cannot turn the plan off while home is still being written', async () => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => (release = resolve));
        let asked = 0;
        const none = { subscriptionTier: 'none', dailyArticleLimit: 0, articlesUsedToday: 0, entitlementExpiresAt: null, resetAt: null, grantExpiresAt: null };
        server.use(
            graphql.operation(async ({ operationName }) => {
                if (operationName !== 'GetUserBilling' || ++asked !== 1) return undefined;
                await held;
                return HttpResponse.json({ data: { userBilling: { __typename: 'UserBilling', ...none } } });
            }),
        );
        let homeWritten: () => void = () => undefined;
        const ensure = jest.spyOn(countryFact, 'ensureCountryFact').mockReturnValue(new Promise<void>((resolve) => (homeWritten = resolve)));
        const before = syncEntitlement({ force: true });
        await waitFor(() => expect(asked).toBe(1));
        expect(await startTrial()).toBe('started');
        release();
        await before;
        expect(useSubscriptionStore.getState().serverTier).toBe('individual');
        homeWritten();
        ensure.mockRestore();
    });

    it('keeps its end date when a read from before the start is still out', async () => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => (release = resolve));
        let reads = 0;
        server.use(
            graphql.operation(async ({ operationName }) => {
                if (operationName !== 'GetTrialOffer' || ++reads !== 1) return undefined;
                await held;
                const trialOffer = { __typename: 'TrialOffer', eligible: true, days: 30, endsAt: null };
                return HttpResponse.json({ data: { userBilling: { __typename: 'UserBilling', entitlementExpiresAt: null, trialOffer } } });
            }),
        );
        const before = fetchTrialOffer();
        await waitFor(() => expect(reads).toBe(1));
        expect(await startTrial()).toBe('started');
        const after = fetchTrialOffer();
        setTimeout(release, 100);
        await Promise.all([before, after]);
        expect(useSubscriptionStore.getState().trialEndsAt).not.toBeNull();
    });

    it('not for the next account when the reader signs out during the start', async () => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => (release = resolve));
        const cancel = (notifications as unknown as { cancelScheduledNotificationAsync: jest.Mock }).cancelScheduledNotificationAsync;
        cancel.mockImplementationOnce(() => held);
        const calls = cancel.mock.calls.length;
        const start = startTrial();
        await waitFor(() => expect(cancel.mock.calls.length).toBeGreaterThan(calls));
        useUserStore.setState({ userId: 'someone-else' });
        useSubscriptionStore.getState().reset();
        release();
        expect(await start).toBe('failed');
        expect(useSubscriptionStore.getState().serverTier).toBeNull();
    });
});

describe('scheduleTrialNotice', () => {
    it('schedules 3 days before the end, and nothing for a near, past or missing end', async () => {
        // An end on no exact hour: a trial the reader started.
        const now = Date.UTC(2026, 11, 20, 9, 12, 7);
        await scheduleTrialNotice(new Date(now + 10 * 86_400_000).toISOString(), now);
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
        const when = notifications.scheduleNotificationAsync.mock.calls[0][0].trigger.date as Date;
        expect(when.getTime()).toBe(now + 7 * 86_400_000);
        for (const end of [new Date(now + 86_400_000).toISOString(), new Date(now - 1).toISOString(), null]) {
            await scheduleTrialNotice(end, now);
        }
        expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });

    describe('free days given by the server (an end on an exact hour)', () => {
        const cancel = () => (notifications as unknown as { cancelScheduledNotificationAsync: jest.Mock }).cancelScheduledNotificationAsync;
        const gift = () => new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 10 * 86_400_000).toISOString();
        const ordinary = () => new Date(Date.parse(gift()) + 90_000).toISOString();
        const reminders = (on: boolean) =>
            useUserStore.setState({ userPersona: { notificationsEnabled: on } as never, lastFetchedAt: Date.now() });
        afterEach(() => useUserStore.setState({ userPersona: null, lastFetchedAt: null }));

        it('only with the reader\'s reminders on', async () => {
            reminders(false);
            await scheduleTrialNotice(gift());
            expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
            reminders(true);
            await scheduleTrialNotice(gift());
            expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
        });

        it('a trial the reader started does not depend on them', async () => {
            reminders(false);
            await scheduleTrialNotice(ordinary());
            expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
        });

        it('with the setting not read yet, it is read first', async () => {
            const read = jest.spyOn(useUserStore.getState(), 'fetchUserPersona').mockImplementation(async () => {
                reminders(true);
                return useUserStore.getState().userPersona;
            });
            useUserStore.setState({ userPersona: null, userId: 'user-1' });
            await scheduleTrialNotice(gift());
            expect(read).toHaveBeenCalledTimes(1);
            expect(notifications.scheduleNotificationAsync).toHaveBeenCalled();
            read.mockRestore();
        });

        it('is taken back when reminders go off, and returns when they go on', async () => {
            reminders(true);
            useSubscriptionStore.setState({ trialEndsAt: gift() });
            cancel().mockClear();
            reminders(false);
            await waitFor(() => expect(cancel()).toHaveBeenCalledWith(TRIAL_NOTICE_ID));
            expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
            reminders(true);
            await waitFor(() => expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1));
        });

        it('a trial the reader started keeps its notice when reminders go off', async () => {
            reminders(true);
            useSubscriptionStore.setState({ trialEndsAt: ordinary() });
            cancel().mockClear();
            reminders(false);
            await new Promise((r) => setTimeout(r, 50));
            expect(cancel()).not.toHaveBeenCalled();
        });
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
