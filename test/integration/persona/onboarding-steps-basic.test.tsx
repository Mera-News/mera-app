// Meet Mera, Country and Notifications at their seam: the real steps, the country writer and the OS
// permission faked at the screen's seam (flow/deps and the notification settings hook).
import React from 'react';
import { Keyboard } from 'react-native';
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

  it('starts with only "+ Add"; Add makes the wheel hour a chip and selects it, never asking the OS', async () => {
    await open();
    expect(screen.getByTestId('onboarding-hour-wheel')).toBeTruthy();
    expect(chips()).toHaveLength(0);
    expect(screen.queryByText('Remove 08:00')).toBeNull();
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(chips()).toHaveLength(1);
    expect(screen.getByLabelText('08:00, editing')).toBeTruthy();
    expect(screen.getByText('Remove 08:00')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-hour-remove-8')).toBeNull();
    // Add again at the same hour adds nothing.
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(chips()).toHaveLength(1);
    expect(mockSettings.handleEnableNotifications).not.toHaveBeenCalled();
  });

  it('the wheel edits the selected chip; with none selected it sets the hour Add will add', async () => {
    await open();
    await turn('increment');
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(chips().map((c) => c.props.testID)).toEqual(['onboarding-hour-9']);
    await turn('increment');
    expect(chips().map((c) => c.props.testID)).toEqual(['onboarding-hour-10']);
    expect(screen.getByLabelText('10:00, editing')).toBeTruthy();
  });

  it('a chip tap selects it and Remove deletes the selected chip', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    await turn('increment');
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(chips()).toHaveLength(1);
    // The selected chip is edited by the wheel; a tap on it lets go, so the next Add makes a second chip.
    await fireEvent.press(screen.getByTestId('onboarding-hour-9'));
    expect(screen.queryByText(/^Remove/)).toBeNull();
    await turn('decrement');
    await turn('decrement');
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(chips()).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('onboarding-hour-9'));
    expect(screen.getByLabelText('09:00, editing')).toBeTruthy();
    expect(screen.getByLabelText('07:00, edit')).toBeTruthy();
    await fireEvent.press(screen.getByText('Remove 09:00'));
    expect(chips()).toHaveLength(1);
    expect(screen.queryByText(/^Remove/)).toBeNull();
  });

  it('the wide Turn on notifications asks the OS once and finishes with the chips hours', async () => {
    const onFinish = await open();
    await turn('increment');
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(action?.label).toBe('Turn on notifications');
    expect(action?.wide).toBe(true);
    await act(async () => action?.onPress());
    await waitFor(() => expect(onFinish).toHaveBeenCalledWith([9]));
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);
  });

  it('with no chip it asks once and finishes with the wheel hour', async () => {
    const onFinish = await open();
    await turn('increment');
    await act(async () => action?.onPress());
    await waitFor(() => expect(onFinish).toHaveBeenCalledWith([9]));
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);
  });

  it('an already refused permission shows Open Settings, and Finish ends onboarding with the hours', async () => {
    mockSettings.osRefused = true;
    const onFinish = await open();
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    await fireEvent.press(screen.getByTestId('onboarding-open-settings'));
    expect(mockSettings.openDeviceSettings).toHaveBeenCalled();
    expect(action?.label).toBe('Finish');
    await act(async () => action?.onPress());
    expect(onFinish).toHaveBeenCalledWith([8]);
    expect(mockSettings.handleEnableNotifications).not.toHaveBeenCalled();
  });
});
