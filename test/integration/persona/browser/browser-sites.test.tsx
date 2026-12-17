// Settings > Browser's site list: every site with a cookie choice or kept data, read from the real
// settings rows; deleting one clears its data, its cookie choice and its kept entry. The native
// browser module is the faked edge.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect } from 'expo-router';
import React from 'react';
import BrowserSettingsScreen from '@/components/custom/config-mera/BrowserSettingsScreen';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

const mockWipeSite = jest.fn(async (_key: string) => undefined);
jest.mock('@/lib/translation/language-models', () => require('./fake-language-models').fakeLanguageModelsModule());
jest.mock('mera-news-browser', () => ({
  wipeSite: (k: string) => mockWipeSite(k),
  capabilities: () => ({ siteContainers: true }),
}));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.getState().reset();
  // The list loads on focus; the integration setup's useFocusEffect is a no-op.
  jest.mocked(useFocusEffect).mockImplementation((cb: () => void) => React.useEffect(cb, [cb]));
  jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
});

const confirm = async (yes: boolean) => {
  await act(async () => settleDialog(useDialogQueue.getState().queue[0].id, yes));
};

it('lists sites with their cookie choice or kept sign-ins, and deletes one after asking', async () => {
  await setSetting('browser_cookie_site_modes', '{"a.com":"accept"}');
  await setSetting('browser_kept_sites', '{"b.org":["b"]}');
  await render(<BrowserSettingsScreen onBack={() => {}} />);

  expect((await screen.findByTestId('browser-site-a.com')).props.accessibilityLabel).toContain('Accept all cookies');
  expect(screen.getByTestId('browser-site-b.org').props.accessibilityLabel).toContain('Sign-ins kept');

  fireEvent.press(screen.getByTestId('browser-site-b.org'));
  await confirm(false);
  expect(mockWipeSite).not.toHaveBeenCalled();

  fireEvent.press(screen.getByTestId('browser-site-b.org'));
  await confirm(true);
  await waitFor(() => expect(screen.queryByTestId('browser-site-b.org')).toBeNull());
  expect(mockWipeSite).toHaveBeenCalledWith('b.org');
  expect(await getSetting('browser_kept_sites')).toBe('{}');
  expect(toastManager.showInfo).toHaveBeenCalledWith('Site data deleted');
  expect(screen.getByTestId('browser-site-a.com')).toBeTruthy();
}, 20_000); // the first render of the screen in a fresh process loads the browser settings graph
