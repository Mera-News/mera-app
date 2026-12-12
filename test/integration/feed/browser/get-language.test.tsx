// The pack-missing line's Get button: the only path that may show Apple's download sheet.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { renderInModal } from './nav';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
import { translatePageBatch, bumpPageEpoch } from '@/lib/translation-service';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('@/lib/user-context/user-geo-language-context', () => ({ useUserGeoLanguageContext: () => null }));
jest.mock('@/lib/subscriptions/subscribe-flow', () => ({ holdRestartAcrossPurchase: jest.fn() }));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('expo-translate-text', () => ({
  __esModule: true,
  TranslationError: class extends Error {},
  onTranslateTask: jest.fn(async ({ input }: { input: unknown }) => ({ translatedTexts: input })),
  onPrepareTranslation: jest.fn(),
}));
jest.mock('@/lib/lang-packs', () => ({ __esModule: true, langPackStatus: jest.fn(), detectLanguage: jest.fn(), mlkitLanguages: () => [], downloadedModels: async () => [] }));
jest.mock('mera-news-browser', () => {
  const R = require('react');
  const view: { props: any; mounts: number } = { props: null, mounts: 0 };
  return {
    __view: view,
    isBrowserAvailable: () => true,
    capabilities: () => ({ siteContainers: true, allFramesAtStart: true, isolatedWorld: true }),
    siteKeyOf: (u: string) => new URL(u).hostname.replace(/^www\./, ''),
    sweep: jest.fn(),
    wipeSite: jest.fn(async () => ({ deferred: false })),
    wipeAll: jest.fn(),
    BrowserView: R.forwardRef((p: any, ref: any) => {
      view.props = p;
      R.useEffect(() => {
        view.mounts += 1;
      }, []);
      R.useImperativeHandle(ref, () => ({ goBack: jest.fn(), goForward: jest.fn(), reload: jest.fn(), stop: jest.fn(), setTranslationEnabled: jest.fn() }));
      return null;
    }),
  };
});

const prepare = jest.requireMock('expo-translate-text').onPrepareTranslation as jest.Mock;
const status = jest.requireMock('@/lib/lang-packs').langPackStatus as jest.Mock;
const view = () => (require('mera-news-browser') as any).__view as { props: any; mounts: number };
const PAGE = { url: 'https://pub.com/story', declaredLanguage: 'fr', sample: 'Bonjour' };

const mountWithMissingPack = async () => {
  await renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" sourceLanguage="fr" translate="1" />);
  await waitFor(() => expect(view().props).not.toBeNull());
  await act(async () => {
    expect(await view().props.translation.resolveSource(PAGE)).toBeNull();
  });
};

// The browser screen hosts the toast deck; the real package pulls a native spec jest cannot parse.
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.setState({ translationMode: 'device' }); // the phone's translation; cloud mode is its own suite
  prepare.mockReset();
  status.mockReset();
  status.mockResolvedValue('downloadable');
  view().mounts = 0;
});

describe('Get a language', () => {
  it('shows Get on the pack-missing line without reaching the sheet', async () => {
    await mountWithMissingPack();
    expect(screen.getByTestId('browser-status-action')).toBeTruthy();
    expect(screen.getByText('Get')).toBeTruthy();
    // A page batch with the pack missing never calls the native prepare.
    await translatePageBatch(['Bonjour'], 'fr', 'en', { epoch: bumpPageEpoch() });
    expect(prepare).not.toHaveBeenCalled();
  });

  it('prepares the real pair once on tap, then translates the same page again', async () => {
    prepare.mockResolvedValue({ status: 'prepared' });
    await mountWithMissingPack();
    const first = view().props.translation;
    await act(async () => fireEvent.press(screen.getByTestId('browser-status-action')));
    await waitFor(() => expect(view().mounts).toBe(2));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith({ sourceLangCode: 'fr', targetLangCode: 'en' });
    expect(view().props.initialUrl).toBe('https://pub.com/story');
    expect(view().props.translation).not.toBe(first);
    status.mockResolvedValue('installed');
    expect(await view().props.translation.resolveSource(PAGE)).toBe('fr');
  });

  it('says it cannot translate when the download is cancelled, and does not remount', async () => {
    prepare.mockResolvedValue({ status: 'cancelled' });
    await mountWithMissingPack();
    await act(async () => fireEvent.press(screen.getByTestId('browser-status-action')));
    expect(await screen.findByText("This page can't be translated on this phone.")).toBeTruthy();
    expect(view().mounts).toBe(1);
  });

  it('says it cannot translate when the native call throws', async () => {
    prepare.mockRejectedValue(new Error('boom'));
    await mountWithMissingPack();
    await act(async () => fireEvent.press(screen.getByTestId('browser-status-action')));
    expect(await screen.findByText("This page can't be translated on this phone.")).toBeTruthy();
  });
});
