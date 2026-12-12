// On the ML Kit path a missing model downloads with no status line in the browser (the download toast
// says it, the chip spins). The Apple path keeps its line: language-chip.test.tsx asserts it.
import { act, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { renderInModal } from './nav';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
import { __resetLanguageModelsForTests, useLanguageModels } from '@/lib/translation/language-models';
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
const mockModels = { have: new Set<string>(['en']), release: null as null | ((ok: boolean) => void), mlkit: ['de', 'en', 'fr'] };
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  langPackStatus: jest.fn(async () => 'downloadable'),
  detectLanguage: jest.fn(),
  mlkitLanguages: () => mockModels.mlkit,
  downloadedModels: async () => [...mockModels.have],
  downloadModel: (code: string) =>
    new Promise<void>((res, rej) => {
      mockModels.release = (ok) => (ok ? (mockModels.have.add(code), res()) : rej(new Error('offline')));
    }),
}));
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

const view = () => (require('mera-news-browser') as any).__view as { props: any; mounts: number };
const PAGE = { url: 'https://pub.com/story', declaredLanguage: 'fr', sample: 'Bonjour' };
const mount = () => renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" sourceLanguage="fr" translate="1" />);

// The browser screen hosts the toast deck; the real package pulls a native spec jest cannot parse.
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.setState({ translationMode: 'device' }); // the phone's translation; cloud mode is its own suite
  mockModels.have = new Set(['en']);
  mockModels.release = null;
  __resetLanguageModelsForTests();
});

describe('ML Kit path', () => {
  it('shows no status line while a model downloads, then none after it arrives or fails', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    let done!: Promise<unknown>;
    await act(async () => {
      done = view().props.translation.resolveSource(PAGE);
    });
    await waitFor(() => expect(mockModels.release).not.toBeNull());
    expect(screen.queryByTestId('browser-status')).toBeNull();
    expect(screen.queryByText(/for this phone/)).toBeNull();
    await act(async () => {
      mockModels.release?.(false);
      await done;
    });
    expect(screen.queryByTestId('browser-status')).toBeNull();
    expect(screen.queryByText(/didn't download/)).toBeNull();
  });

  it('translates the page when the models land after a failed download', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    let done!: Promise<unknown>;
    await act(async () => {
      done = view().props.translation.resolveSource(PAGE);
    });
    await waitFor(() => expect(mockModels.release).not.toBeNull());
    await act(async () => {
      mockModels.release?.(false);
      await done;
    });
    const before = view().mounts;
    await act(async () => {
      useLanguageModels.setState((s) => ({ states: { ...s.states, fr: 'onPhone', en: 'onPhone', de: 'onPhone' } }));
    });
    await waitFor(() => expect(view().mounts).toBe(before + 1));
  });

  it('does not reload a later page when the models of an earlier failed page land', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    let done!: Promise<unknown>;
    await act(async () => {
      done = view().props.translation.resolveSource(PAGE);
    });
    await waitFor(() => expect(mockModels.release).not.toBeNull());
    await act(async () => {
      mockModels.release?.(false);
      await done;
    });
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/other', canGoBack: true, canGoForward: false }));
    const before = view().mounts;
    await act(async () => {
      useLanguageModels.setState((s) => ({ states: { ...s.states, fr: 'onPhone', en: 'onPhone', de: 'onPhone' } }));
    });
    expect(view().mounts).toBe(before);
  });
});
