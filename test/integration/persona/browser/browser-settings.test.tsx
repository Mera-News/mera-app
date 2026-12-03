// Settings > Browser: the store's default and persistence, the cookie banner choices writing the
// setting, and Delete all site data. The native browser module is the faked edge.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import BrowserSettingsScreen from '@/components/custom/config-mera/BrowserSettingsScreen';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { initI18nEn } from '@/test/helpers';

const mockWipeAll = jest.fn(async () => undefined);
jest.mock('mera-news-browser', () => ({ wipeAll: () => mockWipeAll() }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.getState().reset();
  mockWipeAll.mockClear();
});

describe('browser settings store', () => {
  it('defaults to rejecting optional cookies', () => {
    expect(useBrowserSettingsStore.getState().cookieMode).toBe('reject');
  });

  it('persists the mode and per-site modes, and reads them back on hydrate', async () => {
    const s = useBrowserSettingsStore.getState();
    s.setCookieMode('accept');
    s.setSiteMode('example.com', 'off');
    await waitFor(async () => expect(await getSetting('browser_cookie_mode')).toBe('accept'));
    await waitFor(async () => expect(await getSetting('browser_cookie_site_modes')).toBe('{"example.com":"off"}'));

    useBrowserSettingsStore.getState().reset();
    await useBrowserSettingsStore.getState().hydrate();
    expect(useBrowserSettingsStore.getState().cookieMode).toBe('accept');
    expect(useBrowserSettingsStore.getState().siteModes).toEqual({ 'example.com': 'off' });

    useBrowserSettingsStore.getState().setSiteMode('example.com', null);
    await waitFor(async () => expect(await getSetting('browser_cookie_site_modes')).toBe('{}'));
  });
});

describe('Settings > Browser screen', () => {
  it('each cookie banner choice writes the setting', async () => {
    const { getByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    fireEvent.press(getByTestId('browser-cookie-off'));
    await waitFor(async () => expect(await getSetting('browser_cookie_mode')).toBe('off'));
    fireEvent.press(getByTestId('browser-cookie-accept'));
    await waitFor(async () => expect(await getSetting('browser_cookie_mode')).toBe('accept'));
    fireEvent.press(getByTestId('browser-cookie-reject'));
    await waitFor(async () => expect(await getSetting('browser_cookie_mode')).toBe('reject'));
  });

  it('Delete all site data asks first, then wipes every site and the kept record', async () => {
    await setSetting('browser_kept_sites', '{"example.com":["example"]}');
    const { getByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);

    fireEvent.press(getByTestId('browser-delete-all'));
    const [dialog] = useDialogQueue.getState().queue;
    expect(dialog.destructive).toBe(true);
    expect(mockWipeAll).not.toHaveBeenCalled();
    await act(async () => settleDialog(dialog.id, false));
    expect(mockWipeAll).not.toHaveBeenCalled();

    fireEvent.press(getByTestId('browser-delete-all'));
    await act(async () => settleDialog(useDialogQueue.getState().queue[0].id, true));
    await waitFor(() => expect(mockWipeAll).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await getSetting('browser_kept_sites')).toBe('{}'));
  });
});
