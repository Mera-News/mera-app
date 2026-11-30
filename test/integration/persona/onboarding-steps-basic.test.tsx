// Meet Mera, Country and Notifications at their seam: the real steps, the country writer and the OS
// permission faked at the screen's seam (flow/deps and the notification settings hook).
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  createBackRegistry,
  OnboardingBackContext,
} from '@/components/custom/onboarding/flow/back';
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
const wrap = (ui: React.ReactElement) =>
  render(
    <GestureHandlerRootView>
      <OnboardingBackContext.Provider value={registry}>{ui}</OnboardingBackContext.Provider>
    </GestureHandlerRootView>,
  );

beforeAll(initI18nEn);
beforeEach(() => {
  mockSaveCountry.mockClear();
  mockSettings.osRefused = false;
  mockSettings.handleEnableNotifications.mockClear();
  stepProps.onDone.mockClear();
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
    expect(screen.getByText('I live in the Netherlands')).toBeTruthy();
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
    error.mockRestore();
  });

  it('a typo with no match says so', async () => {
    await wrap(<CountryStep {...stepProps} counts={counts} />);
    await fireEvent.changeText(screen.getByTestId('onboarding-country-field-input'), 'zzzzqq');
    expect(await screen.findByText('No country found')).toBeTruthy();
    expect(mockSaveCountry).not.toHaveBeenCalled();
  });

  it('a saved country opens answered, with the arrow moving on', async () => {
    await wrap(<CountryStep {...stepProps} counts={{ ...counts, country: 'NL' }} />);
    expect(screen.getByText('I live in the Netherlands')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('onboarding-country-next'));
    expect(stepProps.onDone).toHaveBeenCalled();
  });
});

describe('notifications', () => {
  const counts = { country: 'NL', follows: 3, facts: 3, sources: 0 };
  const open = async (onFinish = jest.fn()) => {
    await wrap(<NotificationsStep {...stepProps} counts={counts} onFinish={onFinish} />);
    return onFinish;
  };

  it('starts with 08:00 and 18:00; a chip opens one hour wheel that moves it; Back closes the wheel', async () => {
    await open();
    expect(screen.getByText('08:00')).toBeTruthy();
    expect(screen.getByText('18:00')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('onboarding-hour-8'));
    const wheel = screen.getByTestId('onboarding-hour-wheel');
    expect(wheel.props.accessibilityRole).toBe('adjustable');
    await fireEvent(wheel, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await screen.findByTestId('onboarding-hour-9');
    expect(screen.queryByTestId('onboarding-hour-8')).toBeNull();

    await act(async () => void registry.closeTop());
    expect(screen.queryByTestId('onboarding-hour-wheel')).toBeNull();
  });

  it('"+ Add" adds an hour and "Remove" takes one away', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('onboarding-hour-add'));
    expect(screen.getByTestId('onboarding-hour-12')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove 18:00'));
    expect(screen.queryByTestId('onboarding-hour-18')).toBeNull();
  });

  it('Turn on asks the OS, and whatever it answers finishes with the hours', async () => {
    const onFinish = await open();
    await fireEvent.press(screen.getByTestId('onboarding-turn-on'));
    await waitFor(() => expect(onFinish).toHaveBeenCalledWith([8, 18]));
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalled();
  });

  it('an already refused permission shows Open Settings and lets the reader continue', async () => {
    mockSettings.osRefused = true;
    const onFinish = await open();
    expect(screen.queryByTestId('onboarding-turn-on')).toBeNull();
    await fireEvent.press(screen.getByTestId('onboarding-open-settings'));
    expect(mockSettings.openDeviceSettings).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('onboarding-notify-continue'));
    expect(onFinish).toHaveBeenCalledWith([8, 18]);
  });
});
