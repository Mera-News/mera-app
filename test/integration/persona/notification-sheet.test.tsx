/**
 * The notification sheets at their host seam (NotificationSheetHost, mounted once in the logged-in
 * layout): What's new opens from the update-notes store wherever the reader is, Update ready opens from
 * an update_available row tap, and a sheet's action runs only after the sheet has gone. Real stores,
 * real notification service, real tapNotification. Mocked: the RN Modal native spec and expo-updates
 * (native edges).
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { t } from 'i18next';
import NotificationSheetHost from '@/components/custom/notifications/NotificationSheetHost';
import { tapNotification, useNotificationSheet } from '@/components/custom/notifications/notification-actions';
import { getAll, notify } from '@/lib/database/services/notification-service';
import { RESTART_FOR_UPDATE, UPDATE_AVAILABLE, useOpenUpdateNotes } from '@/lib/ota-notice';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';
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
    useNotificationSheet.setState({ updateReady: null, updateReadyOpen: false, notesAt: null });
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

describe('Update ready', () => {
    const seedUpdate = async () => {
        const row = await notify({
            type: UPDATE_AVAILABLE,
            title: 'notificationCenter.update.availableTitle',
            body: 'notificationCenter.update.availableBody',
            source: 'ota',
            actions: [{ id: RESTART_FOR_UPDATE, labelKey: 'notificationCenter.update.restart' }],
        });
        if (!row) throw new Error('no row');
        return row;
    };

    it('a row tap opens it with Restart (filled) and Not now (outlined)', async () => {
        await render(<NotificationSheetHost />);
        const row = await seedUpdate();
        await act(() => tapNotification(row));
        expect(screen.getByText(t('notificationCenter.update.availableTitle'))).toBeTruthy();
        expect(screen.getByText(t('notificationCenter.update.availableBody'))).toBeTruthy();
        expect(StyleSheet.flatten(screen.getByTestId('update-ready-restart').props.style)).toMatchObject({
            height: 50,
            backgroundColor: c.accent,
        });
        expect(StyleSheet.flatten(screen.getByTestId('update-ready-not-now').props.style)).toMatchObject({
            height: 50,
            borderWidth: 1,
        });
    });

    it('Restart closes the sheet first and runs the restart only once it has gone', async () => {
        await render(<NotificationSheetHost />);
        const row = await seedUpdate();
        await act(() => tapNotification(row));
        await fireEvent.press(screen.getByTestId('update-ready-restart'));
        expect(useNotificationSheet.getState().updateReadyOpen).toBe(false);
        // Long enough for an action started on the tap to land, well short of the 1200 ms fallback.
        await act(() => new Promise((r) => setTimeout(r, 300)));
        expect(await statusOf(row.id)).toBe('read');
        // The sheet reports it has gone: now, and only now, the restart runs.
        await act(() => mockDismiss?.());
        await waitFor(async () => expect(await statusOf(row.id)).toBe('actioned'), { timeout: 600 });
    });

    it('Not now closes it and runs nothing', async () => {
        await render(<NotificationSheetHost />);
        const row = await seedUpdate();
        await act(() => tapNotification(row));
        await fireEvent.press(screen.getByTestId('update-ready-not-now'));
        expect(useNotificationSheet.getState().updateReadyOpen).toBe(false);
        await act(() => new Promise((r) => setTimeout(r, 1400)));
        expect(await statusOf(row.id)).toBe('read');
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
