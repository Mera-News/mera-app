// Meet Mera, Country and Notifications at their seam: the real steps, the country writer and the OS
// permission faked at the screen's seam (flow/deps and the notification settings hook).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  createBackRegistry,
  OnboardingBackContext,
} from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import NotificationsStep from '@/components/custom/onboarding/steps/NotificationsStep';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-localization', () => ({
  ...jest.requireActual('expo-localization'),
  getCalendars: () => [{ uses24hourClock: true }],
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
  mockSettings.osRefused = false;
  mockSettings.handleEnableNotifications.mockClear();
  stepProps.onDone.mockClear();
  action = null;
});

describe('notifications', () => {
  const counts = { country: 'NL', follows: 3, facts: 3, sources: 0 };
  const open = async (onFinish = jest.fn()) => {
    await wrap(<NotificationsStep {...stepProps} counts={counts} onFinish={onFinish} />);
    return onFinish;
  };
  const turn = (name: 'increment' | 'decrement') =>
    fireEvent(screen.getByTestId('hour-picker-wheel'), 'accessibilityAction', { nativeEvent: { actionName: name } });
  const chips = () => screen.queryAllByTestId(/^hour-picker-\d+$/);
  const save = () => screen.getByTestId('hour-picker-save');

  it('opens on the wheel with Save on for the hour shown, and no Continue yet', async () => {
    await open();
    expect(screen.getByTestId('hour-picker-wheel')).toBeTruthy();
    expect(save().props.accessibilityState?.disabled).toBeFalsy();
    expect(chips()).toHaveLength(0);
    expect(action).toBeNull();
    await act(async () => fireEvent.press(save()));
    expect(chips().map((c) => c.props.testID)).toEqual(['hour-picker-8']);
  });

  it('Save adds the hour and asks the OS once, the first time only; then Continue finishes with the hours', async () => {
    const onFinish = await open();
    await turn('increment');
    await act(async () => fireEvent.press(save()));
    expect(chips().map((c) => c.props.testID)).toEqual(['hour-picker-9']);
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('hour-picker-wheel')).toBeNull();

    // "+ Add" reopens the wheel on the next free hour; a second Save asks nothing.
    await fireEvent.press(screen.getByTestId('hour-picker-add'));
    await act(async () => fireEvent.press(save()));
    expect(chips().map((c) => c.props.testID)).toEqual(['hour-picker-9', 'hour-picker-10']);
    expect(mockSettings.handleEnableNotifications).toHaveBeenCalledTimes(1);

    expect(action).toMatchObject({ enabled: true });
    await act(async () => action?.onPress());
    expect(onFinish).toHaveBeenCalledWith([9, 10]);
  });

  it('a chip tap selects it and Remove deletes it', async () => {
    await open();
    await turn('increment');
    await act(async () => fireEvent.press(save()));
    await fireEvent.press(screen.getByTestId('hour-picker-9'));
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
    await act(async () => action?.onPress());
    expect(onFinish).toHaveBeenCalledWith([9]);
  });
});
