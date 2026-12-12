// Settings > Browser: the store's default and persistence, the cookie banner choices writing the
// setting, and Delete all site data. The native browser module is the faked edge.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Platform } from 'react-native';
import BrowserSettingsScreen from '@/components/custom/config-mera/BrowserSettingsScreen';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { router } from 'expo-router';
import { initI18nEn } from '@/test/helpers';
import { fakeModels } from './fake-language-models';

const mockWipeAll = jest.fn(async () => undefined);
jest.mock('@/lib/translation/language-models', () => require('./fake-language-models').fakeLanguageModelsModule());
jest.mock('mera-news-browser', () => ({ wipeAll: () => mockWipeAll(), capabilities: () => ({ siteContainers: true }) }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.getState().reset();
  fakeModels.reset();
  useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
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

const PROTECTIONS = ['permissions', 'motionSensors', 'askBeforeOpen', 'dialogLimit', 'httpsUpgrade'] as const;
const LABELS = {
  permissions: 'Block location, camera and microphone',
  motionSensors: 'Block motion sensors',
  askBeforeOpen: 'Ask before a page opens another app',
  dialogLimit: 'Limit repeated page messages',
  httpsUpgrade: 'Always use secure connections',
} as const;

describe('safety protection switches', () => {
  it('each one is on by default, persists as off, hydrates and resets', async () => {
    const s = () => useBrowserSettingsStore.getState();
    for (const n of PROTECTIONS) expect(s().protections[n]).toBe(true);
    for (const n of PROTECTIONS) {
      s().setProtection(n, false);
      expect(s().protections[n]).toBe(false);
      await waitFor(async () => expect(JSON.parse((await getSetting('browser_protections')) ?? '{}')[n]).toBe(false));
      s().reset();
      for (const m of PROTECTIONS) expect(s().protections[m]).toBe(true);
      await s().hydrate();
      expect(s().protections[n]).toBe(false);
      for (const m of PROTECTIONS.filter((m) => m !== n)) expect(s().protections[m]).toBe(true);
      s().setProtection(n, true);
      await waitFor(async () => expect(await getSetting('browser_protections')).toBe('{}'));
    }
  });

  it('the screen has a switch per protection, which writes the setting', async () => {
    const { getByTestId, getByText } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    for (const n of PROTECTIONS) {
      expect(getByText(LABELS[n])).toBeTruthy();
      expect(getByTestId(`browser-protect-${n}`).props.value).toBe(true);
    }
    fireEvent(getByTestId('browser-protect-askBeforeOpen'), 'valueChange', false);
    await waitFor(() => expect(useBrowserSettingsStore.getState().protections.askBeforeOpen).toBe(false));
    await waitFor(async () => expect(await getSetting('browser_protections')).toBe('{"askBeforeOpen":false}'));
  });

  it('Android hides the two iOS-only rows', async () => {
    const was = Platform.OS;
    Platform.OS = 'android';
    try {
      const { queryByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);
      expect(queryByTestId('browser-protect-motionSensors')).toBeNull();
      expect(queryByTestId('browser-protect-httpsUpgrade')).toBeNull();
      for (const n of ['permissions', 'askBeforeOpen', 'dialogLimit']) expect(queryByTestId(`browser-protect-${n}`)).toBeTruthy();
    } finally {
      Platform.OS = was;
    }
  });
});

describe('Translate pages in Private cloud', () => {
  it('is on by default; turning it off writes device and shows Page languages under it', async () => {
    const { getByTestId, getByText, queryByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    expect(getByText('Translate pages in Private cloud')).toBeTruthy();
    expect(getByTestId('browser-cloud-translate').props.value).toBe(true);
    expect(queryByTestId('browser-page-languages')).toBeNull();
    fireEvent(getByTestId('browser-cloud-translate'), 'valueChange', false);
    await waitFor(async () => expect(await getSetting('browser_translation_mode')).toBe('device'));
    expect(getByTestId('browser-page-languages')).toBeTruthy();
    fireEvent(getByTestId('browser-cloud-translate'), 'valueChange', true);
    await waitFor(async () => expect(await getSetting('browser_translation_mode')).toBe('cloud'));
    expect(queryByTestId('browser-page-languages')).toBeNull();
  });

  it('while On this phone processing is on: no switch, the value and a way to Mera Protocol, and Page languages', async () => {
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
    const { getByTestId, queryByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    expect(queryByTestId('browser-cloud-translate')).toBeNull();
    const row = getByTestId('browser-cloud-translate-row');
    expect(row.props.accessibilityLabel).toBe('Translate pages in Private cloud, off, uses On this phone');
    expect(row.props.accessibilityState?.disabled).toBeFalsy();
    fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith('/logged-in/app_container/you/mera-protocol');
    expect(getByTestId('browser-page-languages')).toBeTruthy();
    expect(useBrowserSettingsStore.getState().translationMode).toBe('cloud'); // the reader's choice is kept for later
  });
});

// Last: its dialog test leaves every later render in this file null.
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
