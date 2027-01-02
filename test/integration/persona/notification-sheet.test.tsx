/**
 * The notification sheets at their host seam (NotificationSheetHost, mounted once in the logged-in
 * layout): What's new opens from the update-notes store wherever the reader is, WhatsNewHost opens it by
 * itself once per feature release when the screen is clear, and a sheet's action runs only after the
 * sheet has gone. Real stores, settings rows, restart holds and notification service. Mocked: the RN
 * Modal native spec and expo-updates (native edges).
 */
import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { t } from 'i18next';
import * as Notifications from 'expo-notifications';
import NotificationSheetHost from '@/components/custom/notifications/NotificationSheetHost';
import { tapNotification, useNotificationSheet } from '@/components/custom/notifications/notification-actions';
import WhatsNewHost, { __resetWhatsNewHostForTests } from '@/components/custom/notifications/WhatsNewHost';
import * as setupAgain from '@/components/custom/setup/begin-setup-again';
import * as freshStart from '@/lib/subscription/fresh-start';
import * as consent from '@/components/custom/feedback-request/feedback-request-consent';
import * as settings from '@/lib/database/services/setting-service';
import { __resetAppRestartForTests, holdAutoRestart, holdRestart } from '@/lib/app-restart';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { authClient } from '@/lib/auth-client';
import { setCurrentPathname } from '@/lib/nav-state';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { __resetPendingNotificationRouteForTests, markStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { wipeAllLocalUserData } from '@/lib/security/local-wipe';
import { usePinStore } from '@/lib/stores/pin-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { handleInitialNotification } from '@/lib/notification-service';
import { getAll, notify } from '@/lib/database/services/notification-service';
import { APP_UPDATED, useOpenUpdateNotes } from '@/lib/ota-notice';
import { COLORS } from '@/lib/theme/tokens';
import { FIXTURE_ACCOUNT, initI18nEn, mockGql, server, setAppState, signInFixtureAccount, useFakeClock } from '@/test/helpers';
import i18n, { ensureLocale } from '@/lib/i18n';

jest.mock('@/components/custom/notifications/ota-notes.json', () => ({
    'Faster feed; calmer start': { pt: 'Feed mais rápido\nInício mais calmo' },
}));

/** The latest Modal's onDismiss: iOS's "the sheet has gone", fired by the test when it chooses. */
let mockDismiss: (() => void) | undefined;
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children, onDismiss }: { visible?: boolean; children?: React.ReactNode; onDismiss?: () => void }) => {
            if (visible) mockDismiss = onDismiss;
            return visible ? <View>{children}</View> : null;
        },
    };
});
// The shared Reanimated mock has no useReducedMotion, which the sheet reads.
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireMock('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('expo-updates', () => ({
    isEnabled: true,
    updateId: null,
    createdAt: null,
    isEmbeddedLaunch: false,
    latestContext: {},
    reloadAsync: async () => {},
    checkForUpdateAsync: async () => ({ isAvailable: false }),
    fetchUpdateAsync: async () => ({ isNew: false }),
}));

const c = COLORS.dark;
const statusOf = async (id: string) => (await getAll()).find((n) => n.id === id)?.status;
// One fixed end for every mock: an end that changes on each read makes the app re-read billing for ever.
const TRIAL_ENDS_AT = new Date(Date.parse(freshStart.FRESH_START_AT) + 30 * 24 * 60 * 60 * 1000).toISOString();
const DUE = { until: TRIAL_ENDS_AT, off: false };
const dayOf = (at: string) => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long' }).format(new Date(at));

const openEndedFact = async () => {
    const { FACTS_ENDED, RESTORE_ENDED_FACTS } = jest.requireActual('@/lib/database/services/fact-expiry');
    const row = await notify({
        type: FACTS_ENDED,
        title: 'notifications.factsEndedTitle',
        body: 'notifications.factsEndedBody',
        source: 'test:facts_ended',
        context: { statements: 'Visiting family in Porto', count: 1, facts: [{ statement: 'Visiting family in Porto' }], undoUntil: Date.now() + 1000 },
        actions: [{ id: RESTORE_ENDED_FACTS, labelKey: 'notifications.factsEndedUndo' }],
    });
    if (!row) throw new Error('no row');
    tapNotification(row);
    return row.id;
};

beforeAll(initI18nEn);
beforeEach(() => {
    useOpenUpdateNotes.setState({ open: false, notes: [], freshStart: undefined });
    useNotificationSheet.setState({ notesAt: null, factsEnded: null, factsEndedOpen: false });
    __resetWhatsNewHostForTests();
});
// Also drops the tap flag, which outlives a test.
afterEach(() => freshStart.markFreshStartSeen());

describe("What's new", () => {
    it('opens from the store anywhere (the "See what\'s new" toast), with dated notes, and Done closes it', async () => {
        await render(<NotificationSheetHost />);
        expect(screen.queryByTestId('update-notes')).toBeNull();
        await act(() =>
            useOpenUpdateNotes.setState({
                open: true,
                notes: [
                    { at: '2026-10-27T09:00:00.000Z', message: 'Duplicate stories now show as one card' },
                    { at: '2026-10-26T09:00:00.000Z', message: 'A new Activity page' },
                ],
            }),
        );
        expect(screen.getByText(t('notificationCenter.update.notesTitle'))).toBeTruthy();
        expect(screen.getByText('Duplicate stories now show as one card')).toBeTruthy();
        expect(screen.getByText('A new Activity page')).toBeTruthy();
        // Opened from the toast, not a row: it just happened.
        expect(screen.getByText(t('notificationCenter.ageNow'))).toBeTruthy();
        const title = screen.getByText(t('notificationCenter.update.notesTitle'));
        expect(StyleSheet.flatten(title.props.style)).toMatchObject({ fontSize: 20, lineHeight: 26, color: c.ink });

        await fireEvent.press(screen.getByTestId('update-notes-done'));
        expect(useOpenUpdateNotes.getState().open).toBe(false);
    });

    it('a row tap after the setup tour card shows the notes, not the tour', async () => {
        await render(<NotificationSheetHost />);
        useOpenUpdateNotes.setState({ freshStart: DUE });
        const row = await notify({
            type: APP_UPDATED,
            title: 'notificationCenter.update.updatedTitle',
            body: 'notificationCenter.update.updatedBody',
            source: 'ota',
            context: { notes: [], since: null },
        });
        if (!row) throw new Error('no row');
        await act(() => tapNotification(row));
        expect(screen.getByTestId('update-notes-done')).toBeTruthy();
        expect(screen.queryByTestId('setup-again-yes')).toBeNull();
    });

    it('shows the translation the bundle carries for the app language, else the note as published', async () => {
        ensureLocale('pt');
        await i18n.changeLanguage('pt');
        try {
            await render(<NotificationSheetHost />);
            await act(() =>
                useOpenUpdateNotes.setState({
                    open: true,
                    notes: [
                        // Read back from EAS with a newline where the space was: still the same note.
                        { at: '2026-10-27T09:00:00.000Z', message: 'Faster feed;\ncalmer start' },
                        { at: '2026-10-26T09:00:00.000Z', message: 'Never translated' },
                    ],
                }),
            );
            expect(screen.getByText('Feed mais rápido\nInício mais calmo')).toBeTruthy();
            expect(screen.queryByText('Faster feed;\ncalmer start')).toBeNull();
            expect(screen.getByText('Never translated')).toBeTruthy();
        } finally {
            await i18n.changeLanguage('en');
        }
    });

    it('with no notes says so', async () => {
        await render(<NotificationSheetHost />);
        await act(() => useOpenUpdateNotes.setState({ open: true, notes: [] }));
        expect(screen.getByText(t('notificationCenter.update.notesEmpty'))).toBeTruthy();
    });
});

describe('The setup tour card', () => {
    const open = async (due: { until: string | null; off: boolean }) => {
        await render(<NotificationSheetHost />);
        await act(() => useOpenUpdateNotes.setState({ open: true, notes: null, freshStart: due }));
    };
    const text = (key: 'title' | 'off' | 'body') => screen.queryByText(t(`notificationCenter.setupAgain.${key}`));
    const gift = () => screen.queryByText(t('notificationCenter.setupAgain.gift', { date: dayOf(TRIAL_ENDS_AT) }));

    it('stands in place of the feature list, and gives the free days with their date', async () => {
        await open(DUE);
        expect(text('title')).toBeTruthy();
        expect(gift()).toBeTruthy();
        expect(text('off')).toBeNull();
        expect(text('body')).toBeTruthy();
        expect(screen.queryByTestId('update-notes-done')).toBeNull();
    });

    it('says Mera AI stays off when the reader switched it off', async () => {
        await open({ until: TRIAL_ENDS_AT, off: true });
        expect(gift()).toBeTruthy();
        expect(text('off')).toBeTruthy();
    });

    it.each([false, true])('with no free days says only what is new (off: %s)', async (off) => {
        await open({ until: null, off });
        expect(screen.queryByText(/free until/)).toBeNull();
        expect(text('off')).toBeNull();
        expect(text('body')).toBeTruthy();
    });

    it('at the largest text size the buttons grow, and the title leaves them room', async () => {
        await open(DUE);
        for (const id of ['setup-again-yes', 'setup-again-no']) {
            const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
            expect(style).toMatchObject({ minHeight: 50, paddingVertical: 10, paddingHorizontal: 16 });
            expect(style.height).toBeUndefined();
        }
        const label = screen.getByText(t('notificationCenter.setupAgain.yes'));
        expect(StyleSheet.flatten(label.props.style)).toMatchObject({ textAlign: 'center' });
        expect(label.props.maxFontSizeMultiplier).toBe(1.4);
        expect(text('title')?.props.maxFontSizeMultiplier).toBe(1.4);
        // The words scroll, so they are never capped.
        expect(text('body')?.props.maxFontSizeMultiplier).toBeUndefined();
    });

    it.each([
        ['What\'s new', async () => useOpenUpdateNotes.setState({ open: true, notes: null, freshStart: undefined }), 'update-notes-done', () => t('notificationCenter.whatsNew.names')],
        ['no notes', async () => useOpenUpdateNotes.setState({ open: true, notes: [], freshStart: undefined }), 'update-notes-done', () => t('notificationCenter.update.notesEmpty')],
        ['the tour', async () => useOpenUpdateNotes.setState({ open: true, notes: null, freshStart: DUE }), 'setup-again-yes', () => t('notificationCenter.setupAgain.body')],
        ['a fact ended', openEndedFact, 'facts-ended-undo', () => /Visiting family in Porto/],
    ])('at the largest text size %s keeps its buttons on screen: the words scroll, the rest is capped', async (_name, show, button, words) => {
        await render(<NotificationSheetHost />);
        await act(async () => void (await show()));
        for (const fixed of [screen.getByRole('header'), within(screen.getByTestId(button)).getByText(/./)]) {
            expect(fixed.props.maxFontSizeMultiplier).toBe(1.4);
        }
        const text = screen.getByText(words());
        expect(text.props.maxFontSizeMultiplier).toBeUndefined();
        let box: typeof text | null = text;
        while (box && !StyleSheet.flatten(box.props.style)?.maxHeight) box = box.parent;
        expect(StyleSheet.flatten(box?.props.style)?.maxHeight).toBeLessThanOrEqual(Dimensions.get('window').height / 2);
    });
});

describe("What's new, by itself once per release", () => {
    const FEED = '/logged-in/app_container/feed';
    const FREE_LINES = ['openSource', 'names', 'searchScript', 'storyLanguage', 'siteData'] as const;
    const wait = (ms = 3000) => act(() => jest.advanceTimersByTimeAsync(ms));
    const app = async (signedIn = true) => {
        if (signedIn) await signInFixtureAccount();
        const view = await render(
            <>
                <NotificationSheetHost />
                <WhatsNewHost />
            </>,
        );
        await wait();
        return view;
    };
    const card = () => screen.queryByTestId('update-notes-done');

    beforeEach(() => {
        consent.__resetFeedbackRequestConsentForTests();
        useFakeClock(Date.UTC(2026, 11, 28, 9), { advanceTimers: true });
        __resetAppRestartForTests();
        __resetPendingNotificationRouteForTests();
        markStartupGatePassed();
        setAppState('active');
        setCurrentPathname(FEED);
        usePinStore.setState({ locked: false });
        useSubscriptionStore.setState({
            tier: null, serverTier: 'none', lastKnownTier: 'none', serverPaid: false, aiOff: false, trialEndsAt: null,
        });
    });
    afterEach(async () => {
        jest.restoreAllMocks();
        endSetup();
        setCurrentPathname('');
        await wait(200);
    });

    it('an updated reader sees the features once, with no date, and never after a relaunch', async () => {
        const first = await app();
        expect(screen.getByText('What\'s new')).toBeTruthy();
        for (const id of FREE_LINES) expect(screen.getByText(t(`notificationCenter.whatsNew.${id}`))).toBeTruthy();
        expect(screen.queryByTestId('whats-new-feedSort')).toBeNull();
        expect(screen.queryByText(t('notificationCenter.ageNow'))).toBeNull();
        expect(screen.queryByText(t('notificationCenter.update.notesEmpty'))).toBeNull();
        // Written when it opens, so a reader who kills the app with it up has had it.
        await expect(getSetting('whats_new_seen')).resolves.toBe('1.5.3');

        await fireEvent.press(screen.getByTestId('update-notes-done'));
        await first.unmount();
        await app();
        expect(card()).toBeNull();
        expect(useOpenUpdateNotes.getState().open).toBe(false);
    });

    it('a reader with Mera AI also reads about trips and events', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        await app();
        expect(screen.getByTestId('whats-new-feedSort')).toBeTruthy();
    });

    it('with Mera AI switched off does not read about what only Mera AI does', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual', aiOff: true });
        await app();
        expect(card()).toBeTruthy();
        expect(screen.queryByTestId('whats-new-feedSort')).toBeNull();
        expect(screen.queryByTestId('whats-new-factSort')).toBeNull();
    });

    it('an account made after the release (setup on the store build) is marked and never shown it', async () => {
        jest.setSystemTime(Date.UTC(2026, 11, 29, 16));
        await app();
        expect(card()).toBeNull();
        await expect(getSetting('whats_new_seen')).resolves.toBe('1.5.3');
    });

    it('with no session yet it waits, writing nothing', async () => {
        // The auth client keeps the last test's session in memory.
        await act(async () => void (await authClient.signOut()));
        await app(false);
        expect(card()).toBeNull();
        await expect(getSetting('whats_new_seen')).resolves.toBeNull();
        await act(() => signInFixtureAccount());
        await wait();
        expect(card()).toBeTruthy();
    });

    it('a paywall that opens while the mark is written is not covered; the card comes after it', async () => {
        const real = settings.setSetting;
        let opened = false;
        jest.spyOn(settings, 'setSetting').mockImplementation(async (key, value) => {
            await real(key, value);
            if (key !== 'whats_new_seen' || opened) return;
            opened = true;
            setCurrentPathname('/logged-in/preferences/manage-subscription');
        });
        await app();
        expect(card()).toBeNull();
        await act(async () => setCurrentPathname(FEED));
        await wait();
        expect(card()).toBeTruthy();
    });

    it('the PIN lock taking the logged-in screens closes it', async () => {
        const view = await app();
        expect(card()).toBeTruthy();
        await view.unmount();
        expect(useOpenUpdateNotes.getState().open).toBe(false);
    });

    it('while new terms wait for an answer it asks again only every 30 seconds', async () => {
        const asked = jest.spyOn(consent, 'consentBlocksFeedbackRequest').mockResolvedValue(true);
        await app();
        await wait(20_000);
        expect(asked).toHaveBeenCalledTimes(1);
        await wait(15_000);
        expect(asked).toHaveBeenCalledTimes(2);
        expect(card()).toBeNull();
    });

    it('a reader already marked (new setup, or seen) gets nothing', async () => {
        await setSetting('whats_new_seen', '1.5.3');
        await app();
        expect(card()).toBeNull();
    });

    it('a mark from an earlier release does not count', async () => {
        await setSetting('whats_new_seen', '1.4.0');
        await app();
        expect(card()).toBeTruthy();
    });

    let release = () => {};
    it.each([
        ['setup', () => beginSetup('user-1'), () => endSetup()],
        ['the PIN lock', () => usePinStore.setState({ locked: true }), () => usePinStore.setState({ locked: false })],
        ['the paywall', () => setCurrentPathname('/logged-in/preferences/manage-subscription'), () => setCurrentPathname(FEED)],
        ['an article from a notification', () => setCurrentPathname('/logged-in/app_container/feed/article'), () => setCurrentPathname(FEED)],
        ['a sheet', () => (release = holdAutoRestart('overlay:sheet')), () => release()],
        ['typed text', () => (release = holdRestart('draft:chat')), () => release()],
        ['an open chat', () => useFloatingChatStore.setState({ isExpanded: true }), () => useFloatingChatStore.setState({ isExpanded: false })],
        ['the background', () => setAppState('background'), () => setAppState('active')],
    ])('waits while %s is up, and opens once it is gone', async (_name, cover, uncover) => {
        cover();
        await app();
        expect(card()).toBeNull();
        await expect(getSetting('whats_new_seen')).resolves.toBeNull();

        await act(async () => void uncover());
        await wait();
        expect(card()).toBeTruthy();
    });

    it('waits for the launch gate to place the reader', async () => {
        __resetPendingNotificationRouteForTests();
        await app();
        expect(card()).toBeNull();
        await act(async () => markStartupGatePassed());
        await wait();
        expect(card()).toBeTruthy();
    });

    it('work nobody sees (a model download) does not hold it back', async () => {
        const done = holdRestart('model-download');
        await app();
        expect(card()).toBeTruthy();
        done();
    });

    describe('the setup tour, offered again', () => {
        const tour = () => screen.queryByTestId('setup-again-yes');
        const offer = () => jest.spyOn(freshStart, 'freshStartDue').mockResolvedValue(DUE);
        const row = () => getSetting('fresh_start');
        const freeTrial = () => {
            useSubscriptionStore.setState({ serverTier: 'individual' });
            server.use(
                mockGql('GetTrialOffer', {
                    userBilling: {
                        __typename: 'UserBillingInfo',
                        entitlementExpiresAt: null,
                        trialOffer: { __typename: 'TrialOffer', eligible: false, days: 30, endsAt: TRIAL_ENDS_AT },
                    },
                }),
            );
        };
        const tapReminder = () => {
            (Notifications as { getLastNotificationResponseAsync: unknown }).getLastNotificationResponseAsync = async () => ({
                notification: { request: { identifier: 'cold-1', content: { data: { type: 'fresh_start' } } } },
            });
            return handleInitialNotification();
        };
        const press = async (id: string) => {
            // The sheet hides its scrim from screen readers.
            await fireEvent.press(screen.getByTestId(id, { includeHiddenElements: true }));
            await act(() => mockDismiss?.());
            await wait(200);
        };

        it('opens by itself before What\'s new, which waits for the next launch', async () => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValueOnce(DUE).mockResolvedValue(null);
            const first = await app();
            expect(tour()).toBeTruthy();
            expect(due).toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String) }), true);
            // Not answered yet.
            await expect(row()).resolves.toBeNull();
            await press('setup-again-no');
            await wait();
            await expect(row()).resolves.toBe('seen');
            // The PIN lock unmounts the host: still the same launch.
            await first.unmount();
            const second = await app();
            expect(card()).toBeNull();
            expect(tour()).toBeNull();
            await expect(getSetting('whats_new_seen')).resolves.toBeNull();

            await second.unmount();
            __resetWhatsNewHostForTests();
            await app();
            expect(card()).toBeTruthy();
        });

        it('a first clear look after 10 seconds asks for a tapped reminder only', async () => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValue(null);
            const done = holdAutoRestart('overlay:sheet');
            await app();
            await wait(10_000);
            expect(due).not.toHaveBeenCalled();
            await act(async () => done());
            await wait();
            expect(due.mock.calls.map((call) => call[1])).toEqual([false]);
            expect(card()).toBeTruthy();
        });

        it('an answer that arrives after 10 seconds opens nothing', async () => {
            const due = jest
                .spyOn(freshStart, 'freshStartDue')
                .mockImplementation(() => new Promise((r) => setTimeout(() => r(DUE), 11_000)));
            await app();
            await wait(15_000);
            expect(due).toHaveBeenCalledTimes(1);
            expect(tour()).toBeNull();
            await expect(row()).resolves.toBeNull();
            expect(card()).toBeTruthy();
        });

        it('with no offer What\'s new opens as before, and it is not asked again', async () => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValue(null);
            await app();
            expect(card()).toBeTruthy();
            await press('update-notes-done');
            await wait();
            expect(due.mock.calls.map((call) => call[1])).toEqual([true]);
        });

        it('a tapped reminder opens it long after launch, also after No thanks', async () => {
            await setSetting('whats_new_seen', '1.5.3');
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValue(null);
            await app();
            await wait(60_000);
            due.mockResolvedValue(DUE);
            for (let i = 0; i < 2; i++) {
                await act(() => freshStart.askFreshStart(FIXTURE_ACCOUNT.userId));
                await wait();
                expect(due).toHaveBeenLastCalledWith(expect.anything(), false);
                expect(tour()).toBeTruthy();
                await press('setup-again-no');
                await wait();
                expect(tour()).toBeNull();
            }
        });

        it('a tap that starts the app opens it once the session is there, before What\'s new, also after No thanks', async () => {
            await act(async () => void (await authClient.signOut()));
            await setSetting('fresh_start', 'seen');
            await setSetting('cached_user_id', FIXTURE_ACCOUNT.userId);
            useUserStore.setState({ userId: null });
            freeTrial();
            await tapReminder();
            await expect(row()).resolves.toBe('asked');

            await app(false);
            expect(tour()).toBeNull();
            expect(card()).toBeNull();
            await act(() => signInFixtureAccount());
            await wait();
            expect(tour()).toBeTruthy();
            expect(card()).toBeNull();
        });

        it('a tap never answered opens nothing for the next account on this phone', async () => {
            useUserStore.setState({ userId: 'first-reader' });
            freeTrial();
            await tapReminder();
            await expect(row()).resolves.toBe('asked');
            await wipeAllLocalUserData(); // the sign-out, with no restart
            await expect(row()).resolves.toBeNull();

            freeTrial();
            await setSetting('whats_new_seen', '1.5.3');
            await app();
            await wait(40_000);
            expect(tour()).toBeNull();
            expect(useOpenUpdateNotes.getState().open).toBe(false);
        });

        it.each([
            ['a tap', () => freshStart.askFreshStart(FIXTURE_ACCOUNT.userId)],
            ['a launch', async () => undefined],
        ])('after %s, an answer not read yet is asked again within 2 seconds, and What\'s new waits for it', async (_name, ask) => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValueOnce('unread').mockResolvedValue(DUE);
            await ask();
            await app();
            expect(due).toHaveBeenCalledTimes(1);
            expect(card()).toBeNull();
            await wait(2000);
            expect(due).toHaveBeenCalledTimes(2);
            expect(tour()).toBeTruthy();
            expect(card()).toBeNull();
        });

        it('an error while asking is asked again as soon', async () => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockRejectedValueOnce(new Error('busy')).mockResolvedValue(DUE);
            await freshStart.askFreshStart(FIXTURE_ACCOUNT.userId);
            await app();
            await wait(2000);
            expect(due).toHaveBeenCalledTimes(2);
            expect(tour()).toBeTruthy();
        });

        it('a tap that stays unread slows down, and What\'s new opens meanwhile', async () => {
            const due = jest.spyOn(freshStart, 'freshStartDue').mockResolvedValue('unread');
            await freshStart.askFreshStart(FIXTURE_ACCOUNT.userId);
            await app();
            await wait(30_000);
            expect(card()).toBeTruthy();
            await press('update-notes-done');
            const asked = due.mock.calls.length;
            await wait(60_000);
            expect(due.mock.calls.length - asked).toBeLessThanOrEqual(2);
        });

        it('before its date nothing opens and nothing is written, and What\'s new opens at once', async () => {
            await app();
            expect(tour()).toBeNull();
            expect(card()).toBeTruthy();
            await expect(row()).resolves.toBeNull();
        });

        it('with its own rules: a tapped reminder on a running free trial gives the date', async () => {
            jest.setSystemTime(Date.parse(freshStart.FRESH_START_AT) + 24 * 60 * 60 * 1000);
            freeTrial();
            await signInFixtureAccount();
            await freshStart.askFreshStart(FIXTURE_ACCOUNT.userId);
            await app(false);
            await wait();
            expect(tour()).toBeTruthy();
            expect(screen.getByText(t('notificationCenter.setupAgain.gift', { date: dayOf(TRIAL_ENDS_AT) }))).toBeTruthy();
        });

        it.each([
            ['setup', () => beginSetup('user-1'), () => endSetup()],
            ['the PIN lock', () => usePinStore.setState({ locked: true }), () => usePinStore.setState({ locked: false })],
            ['the paywall', () => setCurrentPathname('/logged-in/preferences/manage-subscription'), () => setCurrentPathname(FEED)],
        ])('waits while %s is up', async (_name, cover, uncover) => {
            const due = offer();
            cover();
            await app();
            expect(tour()).toBeNull();
            expect(due).not.toHaveBeenCalled();

            await act(async () => void uncover());
            await wait();
            expect(tour()).toBeTruthy();
        });

        it('a screen that opens while it is asked is not covered; the card comes after it', async () => {
            let covered = false;
            jest.spyOn(freshStart, 'freshStartDue').mockImplementation(async () => {
                if (!covered) setCurrentPathname('/logged-in/preferences/manage-subscription');
                covered = true;
                return DUE;
            });
            await app();
            expect(tour()).toBeNull();

            await act(async () => setCurrentPathname(FEED));
            await wait();
            expect(tour()).toBeTruthy();
        });

        it.each([
            ['by itself', async () => undefined],
            ['from a tapped reminder', () => freshStart.askFreshStart(FIXTURE_ACCOUNT.userId)],
        ])('opened %s, the PIN lock takes it and it comes back after, until the reader closes it', async (_name, ask) => {
            offer();
            await ask();
            const view = await app();
            expect(tour()).toBeTruthy();
            await expect(row()).resolves.not.toBe('seen');

            await wait(60_000);
            usePinStore.setState({ locked: true });
            await view.unmount();
            usePinStore.setState({ locked: false });
            const back = await app();
            expect(tour()).toBeTruthy();

            await press('setup-again-scrim');
            await expect(row()).resolves.toBe('seen');
            await back.unmount();
            await app();
            expect(tour()).toBeNull();
        });

        it('a tap while the chat is open waits for the chat to close', async () => {
            await setSetting('whats_new_seen', '1.5.3');
            offer();
            useFloatingChatStore.setState({ isExpanded: true });
            await freshStart.askFreshStart(FIXTURE_ACCOUNT.userId);
            await app();
            await wait(60_000);
            expect(tour()).toBeNull();
            await act(async () => useFloatingChatStore.setState({ isExpanded: false }));
            await wait();
            expect(tour()).toBeTruthy();
        });

        it('left unanswered when the app is closed, it is offered again at the next launch', async () => {
            offer();
            const first = await app();
            expect(tour()).toBeTruthy();
            await first.unmount();
            __resetWhatsNewHostForTests();
            await app();
            expect(tour()).toBeTruthy();
        });

        it.each([
            [false, 'asked'],
            [true, 'seen'],
        ])('Take the tour waits for the sheet to go; started %s leaves the row %s', async (started, left) => {
            offer();
            const begin = jest.spyOn(setupAgain, 'beginSetupAgain').mockResolvedValue(started);
            await app();
            await fireEvent.press(screen.getByTestId('setup-again-yes'));
            expect(begin).not.toHaveBeenCalled();
            await act(() => mockDismiss?.());
            await wait();
            expect(begin).toHaveBeenCalledTimes(1);
            await expect(row()).resolves.toBe(left);
            // Not again in this launch: a setup that could not start comes back at the next one.
            expect(tour()).toBeNull();
        });
    });
});

describe('A fact ended', () => {
    it('a row tap opens Undo and Not now, and Not now brings nothing back', async () => {
        await render(<NotificationSheetHost />);
        let id = '';
        await act(async () => void (id = await openEndedFact()));
        expect(screen.getByTestId('facts-ended-undo')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('facts-ended-not-now'));
        expect(useNotificationSheet.getState().factsEndedOpen).toBe(false);
        await act(() => mockDismiss?.());
        await act(() => new Promise((r) => setTimeout(r, 300)));
        expect(await statusOf(id)).toBe('read');
    });
});
