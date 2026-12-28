// The reminder question of setup is Settings > Notifications itself: the wheel stands with the switch off,
// Save keeps the hour, asks the phone and goes on whatever it answers, and a turned wheel alone writes
// nothing. Real screen, hook, notification service, Apollo over MSW and in-memory DB; expo-notifications
// mocked by the setup.
import React from 'react';
import * as Notifications from 'expo-notifications';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import NotificationSettingsScreen from '@/components/custom/config-mera/NotificationSettingsScreen';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { PENDING_HOURS_SETTING_KEY } from '@/components/custom/onboarding/pending-notification-hours';
import database from '@/lib/database';
import { deleteSetting, getSetting } from '@/lib/database/services/setting-service';
import { beginSetup, endSetup, setSetupHandlers, setSetupStep } from '@/lib/setup/setup-store';
import { useUserStore } from '@/lib/stores/user-store';
import { resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { FIXTURE_ACCOUNT, graphql, HttpResponse, initI18nEn, mockGql, mockGqlError, server, signInFixtureAccount } from '@/test/helpers';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));

configure({ asyncUtilTimeout: 20_000 });

const ask = jest.mocked(Notifications.requestPermissionsAsync) as unknown as jest.Mock;
const read = jest.mocked(Notifications.getPermissionsAsync) as unknown as jest.Mock;
const onAdvance = jest.fn();
let enabled: boolean[] = [];

const toUtc = (local: number) => {
    const d = new Date();
    d.setHours(local, 0, 0, 0);
    return d.getUTCHours();
};

const persona = (notificationsEnabled: boolean) =>
    // The server has a default window even while notifications are off.
    personaFor(Date.now(), { userId: FIXTURE_ACCOUNT.userId, notificationsEnabled, preferredNotificationWindow: [toUtc(18)] });

const pending = async () => JSON.parse((await getSetting(PENDING_HOURS_SETTING_KEY)) ?? 'null');
// Setup hides the dimmed switch from a screen reader.
const hidden = { includeHiddenElements: true };
const switchOn = () => screen.getByTestId('notifications-push-switch', hidden).props.value;
const open = async () => {
    await render(<NotificationSettingsScreen onBack={() => {}} />);
    await screen.findByTestId('notifications-push-switch', hidden);
};
const save = () => act(async () => void fireEvent.press(screen.getByTestId('hour-picker-save')));
const turn = () => fireEvent(screen.getByTestId('hour-picker-wheel'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

beforeAll(initI18nEn);

beforeEach(async () => {
    resetToastQueue();
    useUserStore.setState({ userPersona: null });
    let answer = 'undetermined';
    read.mockReset().mockImplementation(async () => ({ status: answer }));
    ask.mockReset().mockImplementation(async () => ({ status: (answer = 'granted') }));
    onAdvance.mockReset();
    enabled = [];
    server.use(
        mockGql('GetUserPersona', () => ({ userPersonaByUserId: persona(false) })),
        graphql.mutation('UpdateNotificationsEnabled', ({ variables }) => {
            enabled.push((variables as { input: { enabled: boolean } }).input.enabled);
            return HttpResponse.json({ data: { updateNotificationsEnabled: persona(true) } });
        }),
    );
    await signInFixtureAccount();
    await deleteSetting(PENDING_HOURS_SETTING_KEY);
    beginSetup(FIXTURE_ACCOUNT.userId);
    setSetupStep('notifications');
    setSetupHandlers({ onAdvance, onContinue: jest.fn() });
});

afterEach(async () => {
    setSetupHandlers(null);
    endSetup();
    await new Promise((r) => setTimeout(r, 25));
    await database.write(async () => {});
});

it('shows the wheel with the switch off, and no chip for the server default', async () => {
    await open();
    expect(switchOn()).toBe(false);
    expect(screen.getByTestId('hour-picker-wheel')).toBeTruthy();
    expect(screen.queryAllByTestId(/^hour-picker-\d+$/)).toEqual([]);
    // Save stands 12pt inside the bright band.
    expect(screen.getByTestId('setup-reminder-band').props.style).toEqual({ paddingBottom: 12 });
});

it('reads out neither the dimmed switch nor Back, and no status bar tap moves the wheel', async () => {
    await open();
    expect(screen.queryByTestId('notifications-push-switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    for (const id of ['notifications-scroll', 'hour-picker-wheel-scroll']) expect(screen.getByTestId(id, hidden).props.scrollsToTop).toBe(false);
});

it('grows the hours and Save no more than a sheet does, so the picked hour stays on a small phone', async () => {
    await open();
    const row = within(screen.getByTestId('hour-picker-wheel-8', hidden)).getByText(/8/, hidden);
    for (const text of [screen.getByText('Save'), row]) expect(text.props.maxFontSizeMultiplier).toBe(SHEET_MAX_SCALE);
});

it('shows the wheel at once, and says nothing when the server cannot be read', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    let asked = 0;
    server.use(
        graphql.query('GetUserPersona', async () => {
            asked++;
            await held;
            return HttpResponse.json({ errors: [{ message: 'down', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] });
        }),
    );
    await render(<NotificationSettingsScreen onBack={() => {}} />);
    expect(screen.getByTestId('hour-picker-wheel')).toBeTruthy();
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    await act(async () => {
        answer();
        await new Promise((r) => setTimeout(r, 100));
    });
    expect(useToastQueue.getState().entries).toEqual([]);
});

it('Save keeps the hour, asks the phone, turns notifications on and goes on once', async () => {
    await open();
    await turn();
    await save();
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
    expect(await pending()).toEqual([toUtc(9)]);
    expect(ask).toHaveBeenCalled();
    await waitFor(() => expect(enabled).toEqual([true]));
    // Left open behind the next question, the page still shows the hour that was picked.
    await act(async () => endSetup());
    expect(screen.queryAllByTestId(/^hour-picker-\d+$/).map((c) => c.props.testID)).toEqual(['hour-picker-9']);
});

it.each([
    ['the phone refuses', () => ask.mockResolvedValue({ status: 'denied' })],
    ['the question fails', () => ask.mockRejectedValue(new Error('no'))],
])('Save keeps the hour and goes on when %s', async (_what, arrange) => {
    arrange();
    await open();
    await save();
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
    expect(await pending()).toEqual([toUtc(8)]);
    expect(enabled).toEqual([]);
});

it('Save goes on when the server refuses', async () => {
    server.use(mockGqlError('UpdateNotificationsEnabled', 'INTERNAL_SERVER_ERROR'));
    await open();
    await save();
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
    expect(await pending()).toEqual([toUtc(8)]);
});

it('a turned wheel alone writes nothing', async () => {
    await open();
    await turn();
    expect(await pending()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(onAdvance).not.toHaveBeenCalled();
    expect(enabled).toEqual([]);
});

it('outside setup the wheel is away while notifications are off', async () => {
    endSetup();
    await open();
    expect(screen.queryByTestId('hour-picker-wheel')).toBeNull();
});
