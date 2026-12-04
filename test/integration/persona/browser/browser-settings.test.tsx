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
jest.mock('mera-news-browser', () => ({ wipeAll: () => mockWipeAll(), capabilities: () => ({ siteContainers: true }) }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.getState().reset();
  mockWipeAll.mockClear();
});

describe('browser settings store', () => {
  it('defaults to rejecting optional cookies', () => {
    expect(useBrowserSettingsStore.getState().cookieMode).toBe('reject');
  });

  it('persists the mode and reads it back on hydrate', async () => {
    useBrowserSettingsStore.getState().setCookieMode('accept');
    await waitFor(async () => expect(await getSetting('browser_cookie_mode')).toBe('accept'));
    useBrowserSettingsStore.getState().reset();
    await useBrowserSettingsStore.getState().hydrate();
    expect(useBrowserSettingsStore.getState().cookieMode).toBe('accept');
  });
});

describe('Global Privacy Control setting', () => {
  it('is off by default, persists, hydrates and resets', async () => {
    expect(useBrowserSettingsStore.getState().gpc).toBe(false);
    useBrowserSettingsStore.getState().setGpc(true);
    await waitFor(async () => expect(await getSetting('browser_gpc')).toBe('true'));
    useBrowserSettingsStore.getState().reset();
    expect(useBrowserSettingsStore.getState().gpc).toBe(false);
    await useBrowserSettingsStore.getState().hydrate();
    expect(useBrowserSettingsStore.getState().gpc).toBe(true);
  });

  it('the switch row writes it', async () => {
    const { getByTestId, getByText } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    expect(getByText('Ask sites not to sell or share my data')).toBeTruthy();
    fireEvent(getByTestId('browser-gpc'), 'valueChange', true);
    await waitFor(async () => expect(await getSetting('browser_gpc')).toBe('true'));
    expect(useBrowserSettingsStore.getState().gpc).toBe(true);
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
