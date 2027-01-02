// When the setup tour is offered again: the dates, the phone's own row, the gift (a trial end on an
// exact hour) and the reminder reader's wait. Real settings table, stores, trial read and Apollo
// client over MSW. Every clock is built from FRESH_START_AT.
import * as Notifications from 'expo-notifications';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import * as settings from '@/lib/database/services/setting-service';
import { WHATS_NEW_RELEASED_AT } from '@/lib/ota-notice';
import {
    FRESH_START_AT,
    askFreshStart,
    freshStartAsked,
    freshStartDue,
    markFreshStartDone,
    markFreshStartSeen,
} from '@/lib/subscription/fresh-start';
import { http, HttpResponse, mockGql, mockGqlError, server, useFakeClock as fakeClock } from '@/test/helpers';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { problem } = require('@/scripts/check-fresh-start');

const DAY = 24 * 60 * 60 * 1000;
const START = Date.parse(FRESH_START_AT);
const iso = (ms: number) => new Date(ms).toISOString();
const GIFT_END = START + 30 * DAY;
const ORDINARY_END = GIFT_END + 90_000;
const USER = { id: 'user-1', createdAt: iso(WHATS_NEW_RELEASED_AT) };

const at = (ms: number) => fakeClock(ms, { advanceTimers: true });
const billing = (endsAt: number | null, paidUntil: number | null = null) =>
    server.use(
        mockGql('GetTrialOffer', {
            userBilling: {
                __typename: 'UserBillingInfo',
                entitlementExpiresAt: paidUntil === null ? null : iso(paidUntil),
                trialOffer: endsAt === null ? null : { __typename: 'TrialOffer', eligible: false, days: 30, endsAt: iso(endsAt) },
            },
        }),
    );
const reminders = (notificationsEnabled: boolean, preferredNotificationWindow: number[]) =>
    useUserStore.setState({
        userPersona: { notificationsEnabled, preferredNotificationWindow } as never,
        lastFetchedAt: Date.now(),
    });
const row = () => settings.getSetting('fresh_start');

beforeEach(() => {
    useSubscriptionStore.getState().reset();
    useUserStore.setState(useUserStore.getInitialState(), true);
    useUserStore.setState({ userId: USER.id });
    at(START + DAY);
    reminders(false, []);
    billing(GIFT_END);
});
// Drops the tap flag, which outlives a test.
afterEach(() => markFreshStartSeen());

describe('freshStartDue', () => {
    it('opens nothing by itself before the date, or 30 days after it', async () => {
        at(START - 1);
        expect(await freshStartDue(USER, true)).toBeNull();
        at(START + 30 * DAY);
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it.each([
        ['seen before', () => markFreshStartSeen()],
        ['setup finished again', () => markFreshStartDone()],
        ['after its 30 days', async () => at(START + 30 * DAY)],
    ])('a tap opens it whatever came before: %s', async (_name, before) => {
        billing(null, START + 365 * DAY);
        await before();
        await askFreshStart(USER.id);
        expect(await freshStartDue(USER, false)).toEqual({ until: null, off: false });
    });

    it('a tap after the free days ended says nothing of them', async () => {
        at(GIFT_END + DAY);
        await askFreshStart(USER.id);
        expect(await freshStartDue(USER, false)).toEqual({ until: null, off: false });
    });

    it('a tap counts even when its row could not be written', async () => {
        const write = jest.spyOn(settings, 'setSetting').mockRejectedValueOnce(new Error('disk'));
        await expect(askFreshStart(USER.id)).rejects.toThrow('disk');
        write.mockRestore();
        expect(await freshStartDue(USER, false)).toEqual({ until: iso(GIFT_END), off: false });
    });

    it('an ordinary trial: offered with no date', async () => {
        billing(ORDINARY_END);
        expect(await freshStartDue(USER, true)).toEqual({ until: null, off: false });
    });

    it('the gift: offered with its end date', async () => {
        expect(await freshStartDue(USER, true)).toEqual({ until: iso(GIFT_END), off: false });
    });

    it('a gift with 13 days left waits for a tap', async () => {
        at(GIFT_END - 13 * DAY);
        expect(await freshStartDue(USER, true)).toBeNull();
        await askFreshStart(USER.id);
        expect(await freshStartDue(USER, false)).toEqual({ until: iso(GIFT_END), off: false });
    });

    it('a gift with 14 days left still opens by itself', async () => {
        at(GIFT_END - 14 * DAY);
        expect(await freshStartDue(USER, true)).toEqual({ until: iso(GIFT_END), off: false });
    });

    it('a paid reader with no offer is offered with no date', async () => {
        billing(null, START + 365 * DAY);
        expect(await freshStartDue(USER, true)).toEqual({ until: null, off: false });
    });

    it('offline: not an answer, so it can be asked again', async () => {
        server.use(http.post('*/graphql', () => HttpResponse.error()));
        await askFreshStart(USER.id);
        expect(await freshStartDue(USER, true)).toBe('unread');
    });

    it('a reminder reader waits for the reminder until the seventh day', async () => {
        reminders(true, [8]);
        expect(await freshStartDue(USER, true)).toBeNull();
        at(START + 7 * DAY);
        expect(await freshStartDue(USER, true)).not.toBeNull();
    });

    it('a phone that may not show notifications does not wait for a reminder', async () => {
        reminders(true, [8]);
        jest.mocked(Notifications.requestPermissionsAsync).mockClear();
        jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({ status: 'denied' } as never);
        expect(await freshStartDue(USER, true)).not.toBeNull();
        expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    });

    it('an iPhone that delivers quietly may show them, so it waits', async () => {
        reminders(true, [8]);
        const quiet = { status: 'undetermined', ios: { status: 3 } }; // IosAuthorizationStatus.PROVISIONAL
        jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(quiet as never);
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it('reminders on with no hour picked: nothing to wait for', async () => {
        reminders(true, []);
        expect(await freshStartDue(USER, true)).not.toBeNull();
    });

    it('unread reminder settings: waits', async () => {
        useUserStore.setState({ userPersona: null, lastFetchedAt: null });
        server.use(mockGqlError('GetUserPersona', 'INTERNAL_SERVER_ERROR'));
        expect(await freshStartDue(USER, true)).toBe('unread');
    });

    it('a new account is offered only by a tap', async () => {
        const fresh = { ...USER, createdAt: new Date(WHATS_NEW_RELEASED_AT + 1) };
        expect(await freshStartDue(fresh, true)).toBeNull();
        await askFreshStart(USER.id);
        expect(await freshStartDue(fresh, false)).not.toBeNull();
    });

    it('opens by itself only when asked to, and only once', async () => {
        expect(await freshStartDue(USER, false)).toBeNull();
        await markFreshStartSeen();
        expect(await freshStartDue(USER, true)).toBeNull();
        await askFreshStart(USER.id);
        expect(await freshStartDue(USER, false)).not.toBeNull();
    });

    // No plan read yet: the free days have only just been read.
    it('says when the reader switched Mera AI off', async () => {
        useSubscriptionStore.setState({ aiOff: true });
        expect(await freshStartDue(USER, true)).toEqual({ until: iso(GIFT_END), off: true });
    });
});

describe('the row and the tap flag', () => {
    it('after setup was finished it never opens by itself', async () => {
        await markFreshStartDone();
        expect(await row()).toBe('done');
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it('a tap belongs to the account that made it, also after a wipe', async () => {
        const other = { ...USER, id: 'user-2' };
        await askFreshStart(USER.id);
        await settings.deleteSetting('fresh_start'); // what a sign-out does to the row
        expect([freshStartAsked(other.id), await freshStartDue(other, false)]).toEqual([false, null]);
        expect(await freshStartDue(USER, false)).not.toBeNull();
    });

    it('a tap sets the flag until the offer is seen or done; a caller may leave it unset', async () => {
        await askFreshStart(USER.id);
        expect([await row(), freshStartAsked(USER.id)]).toEqual(['asked', true]);
        await markFreshStartSeen();
        expect([await row(), freshStartAsked(USER.id)]).toEqual(['seen', false]);
        await askFreshStart(null);
        expect([await row(), freshStartAsked(USER.id)]).toEqual(['asked', false]);
        await askFreshStart(USER.id);
        await markFreshStartDone();
        expect([await row(), freshStartAsked(USER.id)]).toEqual(['done', false]);
    });
});

describe('the check before publishing', () => {
    it.each([
        ['2027-01-05T10:00:00.000Z', null],
        ['2027-01-05T10:00:01.000Z', /whole hour/],
        ['2027-01-05T11:00:00.000Z', /ahead/],
        ['2099-01-01T10:00:00.000Z', /ahead/],
        ['soon', /whole hour/],
        [undefined, /whole hour/],
    ])('%s', (date, wrong) => {
        const answer = problem(date, Date.parse('2027-01-05T10:30:00Z'));
        if (wrong) expect(answer).toMatch(wrong);
        else expect(answer).toBeNull();
    });
});
