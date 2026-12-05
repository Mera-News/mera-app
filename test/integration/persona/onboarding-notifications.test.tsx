// The onboarding notifications step when the phone has refused notifications: the quiet line, and under it
// Open Device Settings, which runs the settings hook's own trip to phone Settings (the hook finishes turning
// on when the reader comes back allowed). The hook is faked at the step's seam.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import NotificationsStep from '@/components/custom/onboarding/steps/NotificationsStep';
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
