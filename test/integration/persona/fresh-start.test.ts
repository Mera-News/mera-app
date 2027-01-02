// When the setup tour is offered again: the dates, the phone's own row, the gift (a trial end on an
// exact hour) and the reminder reader's wait. Real settings table, stores, trial read and Apollo
// client over MSW. Every clock is built from FRESH_START_AT.
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { getSetting } from '@/lib/database/services/setting-service';
import { WHATS_NEW_RELEASED_AT } from '@/lib/ota-notice';
import {
    FRESH_START_AT,
    askFreshStart,
    freshStartAsked,
    freshStartDue,
    markFreshStartDone,
    markFreshStartSeen,
} from '@/lib/subscription/fresh-start';
import * as meraAi from '@/lib/subscription/use-mera-ai';
import { http, HttpResponse, mockGql, mockGqlError, server, useFakeClock as fakeClock } from '@/test/helpers';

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
const row = () => getSetting('fresh_start');

beforeEach(() => {
    useSubscriptionStore.getState().reset();
    useUserStore.setState(useUserStore.getInitialState(), true);
    useUserStore.setState({ userId: USER.id });
    at(START + DAY);
    reminders(false, []);
    billing(GIFT_END);
});

describe('freshStartDue', () => {
    it('opens nothing before the date, even after a tap', async () => {
        at(START - 1);
        expect(await freshStartDue(USER, true)).toBeNull();
        await askFreshStart();
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it('opens nothing 30 days after the date', async () => {
        at(START + 30 * DAY);
        billing(START + 60 * DAY);
        await askFreshStart();
        expect(await freshStartDue(USER, true)).toBeNull();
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
        await askFreshStart();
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

    it('offline: waits', async () => {
        server.use(http.post('*/graphql', () => HttpResponse.error()));
        await askFreshStart();
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it('a reminder reader waits for the reminder until the seventh day', async () => {
        reminders(true, [8]);
        expect(await freshStartDue(USER, true)).toBeNull();
        at(START + 7 * DAY);
        expect(await freshStartDue(USER, true)).not.toBeNull();
    });

    it('reminders on with no hour picked: nothing to wait for', async () => {
        reminders(true, []);
        expect(await freshStartDue(USER, true)).not.toBeNull();
    });

    it('unread reminder settings: waits', async () => {
        useUserStore.setState({ userPersona: null, lastFetchedAt: null });
        server.use(mockGqlError('GetUserPersona', 'INTERNAL_SERVER_ERROR'));
        expect(await freshStartDue(USER, true)).toBeNull();
    });

    it('a new account is offered only by a tap', async () => {
        const fresh = { ...USER, createdAt: new Date(WHATS_NEW_RELEASED_AT + 1) };
        expect(await freshStartDue(fresh, true)).toBeNull();
        await askFreshStart();
        expect(await freshStartDue(fresh, false)).not.toBeNull();
    });

    it('opens by itself only when asked to, and only once', async () => {
        expect(await freshStartDue(USER, false)).toBeNull();
        await markFreshStartSeen();
        expect(await freshStartDue(USER, true)).toBeNull();
        await askFreshStart();
        expect(await freshStartDue(USER, false)).not.toBeNull();
    });

    it('says when a reader on a plan has Mera AI off', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        const off = jest.spyOn(meraAi, 'getMeraAi').mockReturnValue('off');
        expect(await freshStartDue(USER, true)).toEqual({ until: iso(GIFT_END), off: true });
        off.mockRestore();
    });
});

describe('the row and the tap flag', () => {
    it("'done' beats a tap and is never written over", async () => {
        await markFreshStartDone();
        await askFreshStart();
        expect(await freshStartDue(USER, true)).toBeNull();
        await markFreshStartSeen();
        expect(await row()).toBe('done');
    });

    it('a tap sets the flag until the offer is seen or done; a caller may leave it unset', async () => {
        await askFreshStart();
        expect([await row(), freshStartAsked()]).toEqual(['asked', true]);
        await markFreshStartSeen();
        expect([await row(), freshStartAsked()]).toEqual(['seen', false]);
        await askFreshStart(false);
        expect([await row(), freshStartAsked()]).toEqual(['asked', false]);
        await askFreshStart();
        await markFreshStartDone();
        expect([await row(), freshStartAsked()]).toEqual(['done', false]);
    });
});
