/**
 * The notification sheets at their host seam (NotificationSheetHost, mounted once in the logged-in
 * layout): What's new opens from the update-notes store wherever the reader is, WhatsNewHost opens it by
 * itself once per feature release when the screen is clear, and a sheet's action runs only after the
 * sheet has gone. Real stores, settings rows, restart holds and notification service. Mocked: the RN
 * Modal native spec and expo-updates (native edges).
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { t } from 'i18next';
import NotificationSheetHost from '@/components/custom/notifications/NotificationSheetHost';
import { tapNotification, useNotificationSheet } from '@/components/custom/notifications/notification-actions';
import WhatsNewHost from '@/components/custom/notifications/WhatsNewHost';
import * as consent from '@/components/custom/feedback-request/feedback-request-consent';
import * as settings from '@/lib/database/services/setting-service';
import { __resetAppRestartForTests, holdAutoRestart, holdRestart } from '@/lib/app-restart';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { authClient } from '@/lib/auth-client';
import { setCurrentPathname } from '@/lib/nav-state';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { __resetPendingNotificationRouteForTests, markStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { usePinStore } from '@/lib/stores/pin-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { getAll, notify } from '@/lib/database/services/notification-service';
import { useOpenUpdateNotes } from '@/lib/ota-notice';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn, setAppState, signInFixtureAccount, useFakeClock } from '@/test/helpers';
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
    const actual = jest.requireActual('react-native-reanimated/mock');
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

beforeAll(initI18nEn);
beforeEach(() => {
    useOpenUpdateNotes.setState({ open: false, notes: [] });
    useNotificationSheet.setState({ notesAt: null });
});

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

describe("What's new, by itself once per release", () => {
    const FEED = '/logged-in/app_container/feed';
    const FREE_LINES = ['town', 'sides', 'preferredFirst', 'storyFilter', 'coverage', 'moveTab', 'exportHistory'] as const;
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
        useSubscriptionStore.setState({ tier: null, serverTier: 'none', lastKnownTier: 'none', serverPaid: false });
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
        expect(screen.queryByTestId('whats-new-tripStart')).toBeNull();
        expect(screen.queryByText(t('notificationCenter.ageNow'))).toBeNull();
        expect(screen.queryByText(t('notificationCenter.update.notesEmpty'))).toBeNull();
        // Written when it opens, so a reader who kills the app with it up has had it.
        await expect(getSetting('whats_new_seen')).resolves.toBe('1.5.2');

        await fireEvent.press(screen.getByTestId('update-notes-done'));
        await first.unmount();
        await app();
        expect(card()).toBeNull();
        expect(useOpenUpdateNotes.getState().open).toBe(false);
    });

    it('a reader with Mera AI also reads about trips and events', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        await app();
        expect(screen.getByTestId('whats-new-tripStart')).toBeTruthy();
    });

    it('an account made after the release (setup on the store build) is marked and never shown it', async () => {
        jest.setSystemTime(Date.UTC(2026, 11, 28, 16));
        await app();
        expect(card()).toBeNull();
        await expect(getSetting('whats_new_seen')).resolves.toBe('1.5.2');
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
        await setSetting('whats_new_seen', '1.5.2');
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
});

describe('A fact ended', () => {
    it('a row tap opens Undo and Not now, and Not now brings nothing back', async () => {
        const { FACTS_ENDED, RESTORE_ENDED_FACTS } = jest.requireActual('@/lib/database/services/fact-expiry');
        await render(<NotificationSheetHost />);
        const row = await notify({
            type: FACTS_ENDED,
            title: 'notifications.factsEndedTitle',
            body: 'notifications.factsEndedBody',
            source: 'test:facts_ended',
            context: { statements: 'Visiting family in Porto', count: 1, facts: [{ statement: 'Visiting family in Porto' }], undoUntil: Date.now() + 1000 },
            actions: [{ id: RESTORE_ENDED_FACTS, labelKey: 'notifications.factsEndedUndo' }],
        });
        if (!row) throw new Error('no row');
        await act(() => tapNotification(row));
        expect(screen.getByTestId('facts-ended-undo')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('facts-ended-not-now'));
        expect(useNotificationSheet.getState().factsEndedOpen).toBe(false);
        await act(() => mockDismiss?.());
        await act(() => new Promise((r) => setTimeout(r, 300)));
        expect(await statusOf(row.id)).toBe('read');
    });
});
