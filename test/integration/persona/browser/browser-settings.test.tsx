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

describe('translation mode in the store', () => {
  const mode = () => useBrowserSettingsStore.getState().translationMode;
  const hydrateFresh = async () => {
    useBrowserSettingsStore.getState().reset();
    await useBrowserSettingsStore.getState().hydrate();
  };

  it('a fresh install is hybrid and writes the marker', async () => {
    expect(mode()).toBe('hybrid');
    await hydrateFresh();
    expect(mode()).toBe('hybrid');
    expect(await getSetting('browser_translation_mode')).toBe('hybrid');
    expect(await getSetting('browser_translation_default_v2')).toBe('1');
  });

  it('a stored cloud row becomes hybrid and is rewritten', async () => {
    await setSetting('browser_translation_default_v2', '1');
    await setSetting('browser_translation_mode', 'cloud');
    await hydrateFresh();
    expect(mode()).toBe('hybrid');
    expect(await getSetting('browser_translation_mode')).toBe('hybrid');
  });

  it('a device choice after the marker is kept', async () => {
    await setSetting('browser_translation_default_v2', '1');
    await setSetting('browser_translation_mode', 'device');
    await hydrateFresh();
    expect(mode()).toBe('device');
    expect(await getSetting('browser_translation_mode')).toBe('device');
  });

  it('reset goes back to hybrid', () => {
    useBrowserSettingsStore.getState().setTranslationMode('device');
    useBrowserSettingsStore.getState().reset();
    expect(mode()).toBe('hybrid');
  });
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

describe('Translate pages: Best quality or On this phone', () => {
  const checked = (el: { props: { accessibilityState?: { checked?: boolean } } }) => el.props.accessibilityState?.checked;

  it('starts on Best quality with no line and no Page languages', async () => {
    const { getByTestId, getByText, queryByTestId } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    expect(getByText('Translate pages')).toBeTruthy();
    expect(getByTestId('browser-translate-cloud').props.accessibilityRole).toBe('radio');
    expect(checked(getByTestId('browser-translate-cloud'))).toBe(true);
    expect(checked(getByTestId('browser-translate-device'))).toBe(false);
    expect(queryByTestId('browser-translate-device-note')).toBeNull();
    expect(queryByTestId('browser-page-languages')).toBeNull();
  });

  it('On this phone writes device, shows the accuracy line and Page languages; Best quality takes them away', async () => {
    const { getByTestId, getByText, queryByTestId, queryByText } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    fireEvent.press(getByTestId('browser-translate-device'));
    await waitFor(async () => expect(await getSetting('browser_translation_mode')).toBe('device'));
    expect(checked(getByTestId('browser-translate-device'))).toBe(true);
    expect(getByText('Translations on this phone may be less accurate.')).toBeTruthy();
    expect(getByTestId('browser-page-languages')).toBeTruthy();
    fireEvent.press(getByTestId('browser-translate-cloud'));
    await waitFor(async () => expect(await getSetting('browser_translation_mode')).toBe('hybrid'));
    expect(checked(getByTestId('browser-translate-cloud'))).toBe(true);
    expect(queryByText('Translations on this phone may be less accurate.')).toBeNull();
    expect(queryByTestId('browser-page-languages')).toBeNull();
  });

  it('while On this phone processing is on: On this phone is checked, Best quality opens Mera Protocol', async () => {
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
    const { getByTestId, getByText } = await render(<BrowserSettingsScreen onBack={() => {}} />);
    expect(checked(getByTestId('browser-translate-device'))).toBe(true);
    const cloudRow = getByTestId('browser-translate-cloud');
    expect(checked(cloudRow)).toBe(false);
    expect(cloudRow.props.accessibilityLabel).toBe('Best quality, uses On this phone, opens Mera Protocol');
    expect(cloudRow.props.accessibilityState?.disabled).toBeFalsy();
    fireEvent.press(cloudRow);
    expect(router.push).toHaveBeenCalledWith('/logged-in/app_container/you/mera-protocol');
    expect(useBrowserSettingsStore.getState().translationMode).toBe('hybrid'); // the reader's choice is kept for later
    expect(getByTestId('browser-translate-device-note')).toBeTruthy();
    expect(getByTestId('browser-page-languages')).toBeTruthy();
    expect(getByText('Best quality')).toBeTruthy();
    expect(getByText('On this phone')).toBeTruthy();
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
