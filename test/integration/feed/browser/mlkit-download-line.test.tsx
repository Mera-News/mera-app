// On the ML Kit path a missing model downloads with no status line in the browser (the download toast
// says it, the chip spins). The Apple path keeps its line: language-chip.test.tsx asserts it.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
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
  mlkitTranslate: async (t: string[]) => t.map((x) => `M:${x}`),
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
const mount = () => renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" sourceLanguage="fr" />);

// The client's cloud call, the network edge.
const mockCloud = jest.fn();
jest.mock('@/lib/llm/translate-page', () => ({ TRANSLATE_MAX_ITEMS: 40, TRANSLATE_MAX_CHARS: 4000, translatePageCloud: (...a: unknown[]) => mockCloud(...a) }));
jest.mock('@/lib/llm/on-device-gate', () => ({ cloudAllowed: async () => true }));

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

  // The page's article text went out and nothing came back: the chip says the phone, with no line under the bar,
  // and the card keeps saying that text was sent. "Nothing from it leaves your phone" would be false here.
  it('the chip turns to the phone when the cloud gave no article text, and back when it does', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'hybrid' });
    mockModels.have = new Set(['en', 'fr']);
    mockCloud.mockRejectedValue(Object.assign(new Error('x'), { reason: 'failed' }));
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    const read = async (text: string) => {
      await act(async () => {
        const tr = view().props.translation;
        const [first] = await tr.translate([text], 'fr', 'en', ['article']);
        if (first.draft) await tr.refine([text], 'fr', 'en', ['article']);
        view().props.onTranslationState({ state: 'done', source: 'fr', target: 'en' });
      });
    };
    await act(async () => void (await view().props.translation.resolveSource(PAGE)));
    await act(async () => view().props.onTranslationState({ state: 'translating', source: 'fr', target: 'en' }));
    expect(screen.getByTestId('browser-lang-engine-cloud')).toBeTruthy();
    await read('Bonjour');
    expect(screen.getByTestId('browser-lang-engine-device')).toBeTruthy();
    expect(screen.queryByTestId('browser-status')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('browser-info')));
    expect(screen.getByTestId('browser-info-cloud')).toBeTruthy();
    mockCloud.mockImplementation(async (t: string[]) => t.map((x) => `C:${x}`));
    await read('Plus tard');
    expect(screen.getByTestId('browser-lang-engine-cloud')).toBeTruthy();
  }, 15_000);
});
