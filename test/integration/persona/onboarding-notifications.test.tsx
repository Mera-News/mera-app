// The onboarding notifications step when the phone has refused notifications: the quiet line, and under it
// Open Device Settings, which runs the settings hook's own trip to phone Settings (the hook finishes turning
// on when the reader comes back allowed). The hook is faked at the step's seam.
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import NotificationsStep from '@/components/custom/onboarding/steps/NotificationsStep';
import { AccountService } from '@/lib/account-service';
import { initI18nEn } from '@/test/helpers';

const mockSettings = {
  osRefused: true,
  notificationsEnabled: false,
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

const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
const props = {
  userId: 'user-1',
  news: NEWS,
  onDone: jest.fn(),
  onFinish: jest.fn(),
  counts: { country: 'NL', follows: 3, facts: 3, sources: 0 },
};
const open = () =>
  render(
    <ContinueContext.Provider value={{ set: () => undefined }}>
      <NotificationsStep {...props} />
    </ContinueContext.Provider>,
  );

beforeAll(initI18nEn);
beforeEach(() => {
  mockSettings.osRefused = true;
  mockSettings.openDeviceSettings.mockClear();
});

it('a refused permission shows Open Device Settings under the off line, and a tap opens phone Settings', async () => {
  await open();
  expect(screen.getByText('Notifications are off for Mera News in your phone settings.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Open Device Settings'));
  expect(mockSettings.openDeviceSettings).toHaveBeenCalledTimes(1);
});

it('without a refusal there is no Open Device Settings', async () => {
  mockSettings.osRefused = false;
  await open();
  expect(screen.queryByTestId('onboarding-open-settings')).toBeNull();
});

it('only one main button: Continue is away while the time wheel is open', async () => {
  mockSettings.osRefused = false;
  const set = jest.fn();
  await render(
    <ContinueContext.Provider value={{ set }}>
      <NotificationsStep {...props} />
    </ContinueContext.Provider>,
  );
  const continues = () => set.mock.calls.at(-1)?.[0] != null;
  expect(continues()).toBe(false);

  await fireEvent.press(screen.getByTestId('hour-picker-save'));
  expect(continues()).toBe(true);

  await fireEvent.press(screen.getByTestId('hour-picker-add'));
  expect(screen.getByTestId('hour-picker-save')).toBeTruthy();
  expect(continues()).toBe(false);

  await fireEvent.press(screen.getByTestId('hour-picker-save'));
  expect(continues()).toBe(true);
});

it('a stored time opens with the wheel closed and Continue there; removing the last one brings the wheel back', async () => {
  mockSettings.osRefused = false;
  jest.mocked(AccountService.getUserPersona).mockResolvedValueOnce({ preferredNotificationWindow: [7] } as never);
  const set = jest.fn();
  await render(
    <ContinueContext.Provider value={{ set }}>
      <NotificationsStep {...props} />
    </ContinueContext.Provider>,
  );
  await waitFor(() => expect(screen.queryByTestId('hour-picker-save')).toBeNull());
  expect(set.mock.calls.at(-1)?.[0]).not.toBeNull();

  await fireEvent.press(screen.getByTestId(/^hour-picker-\d+$/));
  await fireEvent.press(screen.getByTestId('hour-picker-remove'));
  expect(screen.getByTestId('hour-picker-save')).toBeTruthy();
});

it('a second tap on "+ Add" closes the wheel: the saved time stays and Continue is back', async () => {
  mockSettings.osRefused = false;
  const set = jest.fn();
  await render(
    <ContinueContext.Provider value={{ set }}>
      <NotificationsStep {...props} />
    </ContinueContext.Provider>,
  );
  await fireEvent.press(screen.getByTestId('hour-picker-save'));
  const add = () => screen.getByTestId('hour-picker-add');
  expect(add().props.accessibilityState).toEqual({ expanded: false });
  await fireEvent.press(add());
  expect(add().props.accessibilityState).toEqual({ expanded: true });
  await fireEvent.press(add());
  expect(screen.queryByTestId('hour-picker-save')).toBeNull();
  expect(screen.getByTestId('hour-picker-8')).toBeTruthy();
  expect(set.mock.calls.at(-1)?.[0]).not.toBeNull();
});
