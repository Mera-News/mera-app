// The reminder question of setup is Settings > Notifications itself: the wheel stands with the switch off and
// no hour chosen, each Save keeps an hour and stays, the first asks the phone, and only the card's Continue
// goes on. Real screen, card, hook, notification service, Apollo over MSW and in-memory DB;
// expo-notifications mocked by the setup.
import React from 'react';
import { StyleSheet } from 'react-native';
import * as Notifications from 'expo-notifications';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import NotificationSettingsScreen from '@/components/custom/config-mera/NotificationSettingsScreen';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { PENDING_HOURS_SETTING_KEY } from '@/components/custom/onboarding/pending-notification-hours';
import SetupCard from '@/components/custom/setup/SetupCard';
import database from '@/lib/database';
import { deleteSetting, getSetting } from '@/lib/database/services/setting-service';
import { beginSetup, endSetup, setSetupAsked, setSetupStep } from '@/lib/setup/setup-store';
import { COLORS } from '@/lib/theme/tokens';
import { useUserStore } from '@/lib/stores/user-store';
import { resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { FIXTURE_ACCOUNT, graphql, HttpResponse, initI18nEn, mockGql, mockGqlError, server, signInFixtureAccount } from '@/test/helpers';
import { Holes, lit, measureAt, measureInWindow, seen } from '@/test/integration/persona/setup-holes';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));

configure({ asyncUtilTimeout: 20_000 });

const ask = jest.mocked(Notifications.requestPermissionsAsync) as unknown as jest.Mock;
const read = jest.mocked(Notifications.getPermissionsAsync) as unknown as jest.Mock;
let enabled: boolean[] = [];
let windows: number[][] = [];

const toUtc = (local: number) => {
    const d = new Date();
    d.setHours(local, 0, 0, 0);
    return d.getUTCHours();
};

const persona = (notificationsEnabled: boolean) =>
    // The hour an earlier setup, or the server, left there.
    personaFor(Date.now(), { userId: FIXTURE_ACCOUNT.userId, notificationsEnabled, preferredNotificationWindow: [toUtc(18)] });

const pending = async () => JSON.parse((await getSetting(PENDING_HOURS_SETTING_KEY)) ?? 'null');
// Setup hides the dimmed switch from a screen reader.
const hidden = { includeHiddenElements: true };
const switchOn = () => screen.getByTestId('notifications-push-switch', hidden).props.value;
const open = async () => {
    await render(<NotificationSettingsScreen onBack={() => {}} />);
    await screen.findByTestId('notifications-push-switch', hidden);
};
/** Something round it takes its touches away. */
const offUnder = (el: { props: Record<string, unknown>; parent: unknown } | null): boolean => !!el && (el.props.pointerEvents === 'none' || offUnder(el.parent as never));
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id, hidden)));
const save = () => press('hour-picker-save');
/** Taps the wheel's row and saves it. */
const add = async (hour: number) => {
    await press(`hour-picker-wheel-${hour}`);
    await save();
};
const chips = () => screen.queryAllByTestId(/^hour-picker-\d+$/).map((c) => c.props.testID);
const wheel = () => screen.queryByTestId('hour-picker-wheel');
const saveOff = () => screen.getByTestId('hour-picker-save').props.accessibilityState?.disabled;
const line = () => screen.getByTestId('setup-card-line').props.children as string;
const restingAt = () => screen.getByTestId('hour-picker-wheel-scroll', hidden).props.contentOffset.y / 44;
const openWithCard = async () => {
    const view = await render(
        <>
            <NotificationSettingsScreen onBack={() => {}} />
            <SetupCard />
        </>,
    );
    await screen.findByTestId('setup-card');
    return view;
};
const ASK = 'When should Mera remind you to catch up?';
const ONE = 'Time added. Add more, or continue.';
const MANY = 'Times added. Add more, or continue.';

beforeAll(initI18nEn);

beforeEach(async () => {
    resetToastQueue();
    useUserStore.setState({ userPersona: null });
    let answer = 'undetermined';
    read.mockReset().mockImplementation(async () => ({ status: answer }));
    ask.mockReset().mockImplementation(async () => ({ status: (answer = 'granted') }));
    enabled = [];
    windows = [];
    server.use(
        mockGql('GetUserPersona', () => ({ userPersonaByUserId: persona(false) })),
        graphql.mutation('UpdateNotificationsEnabled', ({ variables }) => {
            enabled.push((variables as { input: { enabled: boolean } }).input.enabled);
            return HttpResponse.json({ data: { updateNotificationsEnabled: persona(true) } });
        }),
        graphql.mutation('UpdateNotificationWindow', ({ variables }) => {
            windows.push((variables as { input: { preferredNotificationWindow: number[] } }).input.preferredNotificationWindow);
            return HttpResponse.json({ data: { updateNotificationWindow: persona(true) } });
        }),
    );
    await signInFixtureAccount();
    await deleteSetting(PENDING_HOURS_SETTING_KEY);
    beginSetup(FIXTURE_ACCOUNT.userId);
    setSetupStep('notifications');
});

afterEach(async () => {
    endSetup();
    await new Promise((r) => setTimeout(r, 25));
    await database.write(async () => {});
});

it('shows the wheel with the switch off, and no chip for the server default', async () => {
    await open();
    expect(switchOn()).toBe(false);
    expect(screen.getByTestId('hour-picker-wheel')).toBeTruthy();
    expect(screen.queryAllByTestId(/^hour-picker-\d+$/)).toEqual([]);
});

it('reads out neither the dimmed switch nor Back, and no status bar tap moves the wheel', async () => {
    await open();
    expect(screen.queryByTestId('notifications-push-switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    // Nor do they take a tap: the cover over them is only drawn.
    for (const el of [screen.getByTestId('notifications-push-switch', hidden), screen.getByRole('button', { name: 'Back', ...hidden })]) {
        expect(offUnder(el)).toBe(true);
    }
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

it('opens with no hour chosen, resting on the phone hour, and Save off until a row is tapped', async () => {
    const before = new Date().getHours();
    await open();
    const rest = restingAt();
    expect([before, new Date().getHours()]).toContain(rest);
    expect(saveOff()).toBe(true);
    expect(wheel()!.props.accessibilityValue?.text).toBeUndefined();
    expect(screen.queryByTestId('hour-picker-wheel-band', hidden)).toBeNull();
    await save();
    expect(chips()).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    // The resting row counts once tapped.
    await press(`hour-picker-wheel-${rest}`);
    expect(saveOff()).toBe(false);
    expect(wheel()!.props.accessibilityValue.text).toEqual(expect.any(String));
    expect(screen.getByTestId('hour-picker-wheel-band', hidden)).toBeTruthy();
});

it('takes a screen reader swipe as a choice', async () => {
    await open();
    const rest = restingAt();
    await fireEvent(wheel()!, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await save();
    await waitFor(() => expect(chips()).toEqual([`hour-picker-${Math.min(23, rest + 1)}`]));
});

it('takes a turn of the wheel as a choice, but not its own settling', async () => {
    await open();
    const scroll = screen.getByTestId('hour-picker-wheel-scroll', hidden);
    const at = (hour: number) => ({ nativeEvent: { contentOffset: { x: 0, y: hour * 44 } } });
    // Android reports a momentum end of its own when it places the wheel.
    await fireEvent(scroll, 'momentumScrollEnd', at(restingAt()));
    expect(saveOff()).toBe(true);
    await fireEvent(scroll, 'scrollBeginDrag', at(restingAt()));
    await fireEvent(scroll, 'scrollEndDrag', at(5));
    await save();
    await waitFor(() => expect(chips()).toEqual(['hour-picker-5']));
});

it('keeps two times and stays on the question, asking the phone once', async () => {
    await openWithCard();
    expect(line()).toBe(ASK);
    await add(9);
    await waitFor(() => expect(chips()).toEqual(['hour-picker-9']));
    expect(wheel()).toBeNull();
    await waitFor(() => expect(line()).toBe(ONE));
    await waitFor(() => expect(enabled).toEqual([true]));

    await press('hour-picker-add');
    expect(saveOff()).toBe(true);
    await add(20);
    await waitFor(() => expect(chips()).toEqual(['hour-picker-9', 'hour-picker-20']));
    await waitFor(() => expect(line()).toBe(MANY));
    expect(await pending()).toEqual([9, 20].map(toUtc));
    expect(ask).toHaveBeenCalledTimes(1);
    // Past the autosave delay: the finish sends them, not the screen.
    await act(() => new Promise<void>((r) => setTimeout(r, 1000)));
    expect(windows).toEqual([]);
});

it.each([
    ['the phone refuses', () => ask.mockResolvedValue({ status: 'denied' })],
    ['the question fails', () => ask.mockRejectedValue(new Error('no'))],
])('keeps each hour when %s', async (_what, arrange) => {
    arrange();
    await open();
    await add(8);
    await press('hour-picker-add');
    await add(10);
    await waitFor(async () => expect(await pending()).toEqual([8, 10].map(toUtc)));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(enabled).toEqual([]);
});

it('keeps the hour when the server refuses', async () => {
    server.use(mockGqlError('UpdateNotificationsEnabled', 'INTERNAL_SERVER_ERROR'));
    await open();
    await add(8);
    await waitFor(async () => expect(await pending()).toEqual([toUtc(8)]));
});

it('neither shows, counts nor changes the hour an account already had', async () => {
    server.use(mockGql('GetUserPersona', () => ({ userPersonaByUserId: persona(true) })));
    read.mockResolvedValue({ status: 'granted' });
    await openWithCard();
    await waitFor(() => expect(switchOn()).toBe(true));
    expect(chips()).toEqual([]);
    expect(line()).toBe(ASK);
    await add(9);
    await waitFor(() => expect(chips()).toEqual(['hour-picker-9']));
    await press('hour-picker-9');
    await press('hour-picker-remove');
    await waitFor(async () => expect(await pending()).toBeNull());
    await act(() => new Promise<void>((r) => setTimeout(r, 1000)));
    expect(windows).toEqual([]);
    // Outside setup it is there again.
    await act(async () => endSetup());
    await screen.unmount();
    await open();
    await waitFor(() => expect(chips()).toEqual(['hour-picker-18']));
});

it('shows this setup hours again after Back and forward, and counts them', async () => {
    const view = await openWithCard();
    await add(9);
    await press('hour-picker-add');
    await add(20);
    await waitFor(async () => expect(await pending()).toHaveLength(2));
    await view.unmount();
    await openWithCard();
    await waitFor(() => expect(chips()).toEqual(['hour-picker-9', 'hour-picker-20']));
    await waitFor(() => expect(line()).toBe(MANY));
});

it('removing the last time clears the row, brings the question back and opens the wheel', async () => {
    await openWithCard();
    await add(9);
    await waitFor(() => expect(line()).toBe(ONE));
    await press('hour-picker-9');
    await press('hour-picker-remove');
    await waitFor(async () => expect(await pending()).toBeNull());
    await waitFor(() => expect(line()).toBe(ASK));
    expect(saveOff()).toBe(true);
});

it('an hour chosen after "are you sure" brings the question back', async () => {
    await openWithCard();
    await act(async () => setSetupAsked(true));
    expect(line()).not.toBe(ASK);
    await press('hour-picker-wheel-8');
    expect(line()).toBe(ASK);
});

it('opens the wheel and Save first, then each time and "+ Add", and measures again when the content moves', async () => {
    measureAt(14, 300, 374, 52);
    await render(
        <>
            <NotificationSettingsScreen onBack={() => {}} />
            <Holes />
        </>,
    );
    await waitFor(() => expect(lit()).toEqual({ wheel: 'next', save: null }));
    await press('hour-picker-wheel-8');
    await waitFor(() => expect(lit()).toEqual({ wheel: null, save: 'next' }));
    expect(within(screen.getByTestId('hour-picker-wheel-band', hidden)).getByTestId('setup-glow-row-marked', hidden)).toBeTruthy();
    await save();
    await waitFor(() => expect(lit()).toEqual({ 'hour:8': 'quiet', addHour: 'quiet' }));
    await press('hour-picker-8');
    await waitFor(() => expect(lit()).toMatchObject({ remove: null }));
    await press('hour-picker-add');
    await waitFor(() => expect(lit()).toEqual({ 'hour:8': 'marked', addHour: null, wheel: 'next', save: null }));
    measureInWindow().mockImplementation((cb: (...at: number[]) => void) => cb(14, 200, 374, 52));
    await act(async () => screen.getByTestId('notifications-scroll').props.onContentSizeChange(390, 600));
    await waitFor(() => expect(seen.holes.wheel.y).toBe(200));
    measureInWindow().mockReset();
});

it('a tapped time is never crimson, which says "are you sure" in setup', async () => {
    await open();
    await add(9);
    await press('hour-picker-9');
    expect(StyleSheet.flatten(screen.getByTestId('hour-picker-9').props.style)).toMatchObject({ borderWidth: 2, borderColor: COLORS.dark.ink });
});

it('outside setup the wheel is away while notifications are off', async () => {
    endSetup();
    await open();
    expect(screen.queryByTestId('hour-picker-wheel')).toBeNull();
});
