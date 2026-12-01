// Meet Mera, Country and Notifications at their seam: the real steps, the country writer and the OS
// permission faked at the screen's seam (flow/deps and the notification settings hook).
import React from 'react';
import { Keyboard, TextInput } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  createBackRegistry,
  OnboardingBackContext,
} from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import CountryStep from '@/components/custom/onboarding/steps/CountryStep';
import MeetMeraStep from '@/components/custom/onboarding/steps/MeetMeraStep';
import NotificationsStep from '@/components/custom/onboarding/steps/NotificationsStep';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
let mockRegion = 'NL';
jest.mock('expo-localization', () => ({
  ...jest.requireActual('expo-localization'),
  getLocales: () => [{ regionCode: mockRegion, languageTag: 'en-NL' }],
  getCalendars: () => [{ uses24hourClock: true }],
}));

const mockSaveCountry = jest.fn(async (_alpha2: string) => undefined);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
  ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
  saveOnboardingCountry: (alpha2: string) => mockSaveCountry(alpha2),
}));

const mockSettings = {
  osRefused: false,
  isEnabling: false,
  handleEnableNotifications: jest.fn(async () => undefined),
  openDeviceSettings: jest.fn(),
};
jest.mock('@/components/custom/config-mera/useNotificationSettings', () => ({
  useNotificationSettings: () => mockSettings,
}));
jest.mock('@/lib/account-service', () => ({
  AccountService: { getUserPersona: jest.fn(async () => null) },
}));

const NEWS = {
  groups: [],
  anyLoading: false,
  retry: () => undefined,
  shownHeadlineTitles: () => [],
};
const registry = createBackRegistry();
const stepProps = { userId: 'user-1', news: NEWS, onDone: jest.fn() };
// What the step last asked the floating Continue to do (null: no Continue on this page).
let action: ContinueAction | null = null;
const continueRegistry = { set: (next: ContinueAction | null) => { action = next; } };
const wrap = (ui: React.ReactElement) =>
  render(
    <GestureHandlerRootView>
      <ContinueContext.Provider value={continueRegistry}>
        <OnboardingBackContext.Provider value={registry}>{ui}</OnboardingBackContext.Provider>
      </ContinueContext.Provider>
    </GestureHandlerRootView>,
  );

beforeAll(initI18nEn);
beforeEach(() => {
  mockSaveCountry.mockClear();
  mockSettings.osRefused = false;
  mockSettings.handleEnableNotifications.mockClear();
  stepProps.onDone.mockClear();
  action = null;
});

it('Meet Mera says who she is and "Let’s start" never waits', async () => {
  const onStart = jest.fn();
  await wrap(<MeetMeraStep onStart={onStart} />);
  expect(screen.getByText(/^Hi, I'm Mera/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('onboarding-start'));
  expect(onStart).toHaveBeenCalled();
});

describe('country', () => {
  const counts = { country: null, follows: 0, facts: 0, sources: 0 };

  it('offers the phone’s region first, offline, and a tap saves it and reads as a statement', async () => {
    // No polling: each awaited event's act settles the render and the resolved save, so every
    // check below reads the screen once. Polling waits (findBy, waitFor) ran on real timers and
    // overran the test's time under a loaded full run.
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    await fireEvent(screen.getByTestId('onboarding-country-field-input'), 'focus');
    await fireEvent.press(screen.getByTestId('onboarding-country-NL'));
    expect(mockSaveCountry).toHaveBeenCalledWith('NL');
    // The pick moves on by itself; no arrow press.
    expect(stepProps.onDone).toHaveBeenCalledTimes(1);
  });

  it('a focused blank offers Hide keyboard, which dismisses it and goes away with the keyboard', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    const input = screen.getByTestId('onboarding-country-field-input');
    expect(screen.queryByLabelText('Hide keyboard')).toBeNull();
    await fireEvent(input, 'focus');
    await fireEvent.press(screen.getByLabelText('Hide keyboard'));
    expect(dismiss).toHaveBeenCalled();
    await fireEvent(input, 'blur');
    expect(screen.queryByLabelText('Hide keyboard')).toBeNull();
    dismiss.mockRestore();
  });

  it('puts the phone’s region first among matches', async () => {
    mockRegion = 'AL';
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    await fireEvent.changeText(screen.getByTestId('onboarding-country-field-input'), 'a');
    const rows = await screen.findAllByRole('button');
    expect(rows[0].props.testID).toBe('onboarding-country-AL');
    mockRegion = 'NL';
  });

  it('a failed save says so and leaves the question open', async () => {
    const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    mockSaveCountry.mockRejectedValueOnce(new Error('db'));
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    await fireEvent(screen.getByTestId('onboarding-country-field-input'), 'focus');
    await fireEvent.press(await screen.findByTestId('onboarding-country-NL'));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't save your country. Try again.", ''));
    expect(screen.getByTestId('onboarding-country')).toBeTruthy();
    expect(stepProps.onDone).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('a typo with no match says so', async () => {
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    await fireEvent.changeText(screen.getByTestId('onboarding-country-field-input'), 'zzzzqq');
    expect(await screen.findByText('No country found')).toBeTruthy();
    expect(mockSaveCountry).not.toHaveBeenCalled();
  });

  it('on arrival, unanswered, the field takes focus once the screen has come in; answered, it does not', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => undefined);
    const view = await wrap(<CountryStep {...stepProps} counts={counts} />);
    await waitFor(() => expect(focus).toHaveBeenCalled(), { timeout: 2000 });
    await view.unmount();
    focus.mockClear();
    await wrap(<CountryStep {...stepProps} counts={{ ...counts, country: 'NL' }} />);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(focus).not.toHaveBeenCalled();
    focus.mockRestore();
  });

  it('unanswered registers no Continue', async () => {
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    expect(action).toBeNull();
  });

  it('a saved country opens answered, with a Continue that moves on and no round arrow', async () => {
    await wrap(<CountryStep {...stepProps} counts={{ ...counts, country: 'NL' }} />);
    expect(screen.getByText('I live in the Netherlands')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-country-next')).toBeNull();
    expect(action?.enabled).toBe(true);
    action?.onPress();
    expect(stepProps.onDone).toHaveBeenCalledTimes(1);
  });

  it('editing the answered sentence drops the Continue until a pick', async () => {
    await wrap(<CountryStep {...stepProps} counts={{ ...counts, country: 'NL' }} />);
    await fireEvent.press(screen.getByTestId('onboarding-country-statement'));
    expect(action).toBeNull();
  });
});

describe('notifications', () => {
  const counts = { country: 'NL', follows: 3, facts: 3, sources: 0 };
  const open = async (onFinish = jest.fn()) => {
    await wrap(<NotificationsStep {...stepProps} counts={counts} onFinish={onFinish} />);
    return onFinish;
  };
  const turn = (name: 'increment' | 'decrement') =>
    fireEvent(screen.getByTestId('onboarding-hour-wheel'), 'accessibilityAction', { nativeEvent: { actionName: name } });
  const chips = () => screen.queryAllByTestId(/^onboarding-hour-\d+$/);
  const save = () => screen.getByTestId('onboarding-hour-save');

  it('opens on the wheel with Save off until a time is picked, and no Continue yet', async () => {
    await open();
    expect(screen.getByTestId('onboarding-hour-wheel')).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    expect(chips()).toHaveLength(0);
    expect(action).toBeNull();
    await turn('increment');
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('Save adds the hour and asks the OS once, the first time only; then Continue finishes with the hours', async () => {
    const onFinish = await open();
    await turn('increment');
    await act(async () => fireEvent.press(save()));
    expect(chips().map((c) => c.props.testID)).toEqual(['onboarding-hour-9']);
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('onboarding-hour-wheel')).toBeNull();

    // "+ Add" reopens the wheel on the next free hour; a second Save asks nothing.
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    await act(async () => fireEvent.press(save()));
    expect(chips().map((c) => c.props.testID)).toEqual(['onboarding-hour-9', 'onboarding-hour-10']);
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);

    expect(action).toMatchObject({ enabled: true });
    await act(async () => action?.onPress());
    expect(onFinish).toHaveBeenCalledWith([9, 10]);
  });

  it('a chip tap selects it and Remove deletes it', async () => {
    await open();
    await turn('increment');
    await act(async () => fireEvent.press(save()));
    await fireEvent.press(screen.getByTestId('onboarding-hour-9'));
    await fireEvent.press(screen.getByText('Remove 09:00'));
    expect(chips()).toHaveLength(0);
  });

  it('a refused permission keeps the hours, says so in one line, and Continue still finishes', async () => {
    mockSettings.osRefused = true;
    const onFinish = await open();
    await turn('increment');
    await act(async () => fireEvent.press(save()));
    expect(mockSettings.handleEnableNotifications).not.toHaveBeenCalled();
    expect(screen.getByText('Notifications are off for Mera News in your phone settings.')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-open-settings')).toBeNull();
    await act(async () => action?.onPress());
    expect(onFinish).toHaveBeenCalledWith([9]);
  });
});
