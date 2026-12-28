// The language chip and the two expanding panels. Fakes sit at the module edge: the native
// translator (expo-translate-text), the pack questions (lang-packs) and the browser view.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { renderInModal } from './nav';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
import { pageLanguageOptions } from '@/lib/browser/language-options';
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
  const view: { props: any; mounts: number; renders: number } = { props: null, mounts: 0, renders: 0 };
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
      view.renders += 1;
      R.useEffect(() => {
        view.mounts += 1;
      }, []);
      R.useImperativeHandle(ref, () => ({ goBack: jest.fn(), goForward: jest.fn(), reload: jest.fn(), stop: jest.fn(), setTranslationEnabled: jest.fn() }));
      return null;
    }),
  };
});

const device = jest.requireMock('expo-device') as { isDevice: boolean };
const prepare = jest.requireMock('expo-translate-text').onPrepareTranslation as jest.Mock;
const packs = jest.requireMock('@/lib/lang-packs').langPackStatus as jest.Mock;
const wipeSite = () => (require('mera-news-browser') as any).wipeSite as jest.Mock;
const view = () => (require('mera-news-browser') as any).__view as { props: any; mounts: number; renders: number };

// From French: German is on the phone, Spanish and Hindi are not, Japanese cannot be done.
const PACKS: Record<string, string> = { en: 'installed', de: 'installed', es: 'downloadable', hi: 'downloadable' };
const labels = () => screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel);

const mount = () => renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" sourceLanguage="fr" />);
const state = async (e: { state: string; source?: string; target: string }) => {
  await waitFor(() => expect(view().props).not.toBeNull());
  await act(async () => view().props.onTranslationState(e));
};
// What the module does with the translator's answer: skipped (with the source) when the page is
// already in the target, else translating. The seam between translator.ts and the module.
const baseOf = (l: string) => l.toLowerCase().split(/[-_]/)[0];
const loadPage = async (url: string, declaredLanguage: string) => {
  await waitFor(() => expect(view().props?.translation).toBeTruthy());
  await act(async () => {
    const tr = view().props.translation;
    const source = await tr.resolveSource({ url, declaredLanguage, sample: 'x' });
    const skip = !source || baseOf(source) === baseOf(tr.target);
    view().props.onTranslationState({ state: skip ? 'skipped' : 'translating', source: source ?? undefined, target: tr.target });
  });
};
const go = (url: string) => act(async () => view().props.onNavigation({ url, loading: true, progress: 0.1, canGoBack: true, canGoForward: false }));
const open = async () => {
  await act(async () => fireEvent.press(screen.getByTestId('browser-lang-chip')));
  await waitFor(() => expect(screen.getAllByRole('radio').length).toBeGreaterThan(1));
};

// The browser screen hosts the toast deck; the real package pulls a native spec jest cannot parse.
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));

beforeAll(initI18nEn);
beforeEach(() => {
  useBrowserSettingsStore.setState({ translationMode: 'device' }); // the phone's translation; cloud mode is its own suite
  device.isDevice = true;
  prepare.mockReset();
  packs.mockReset();
  packs.mockImplementation(async (_s: string, t: string) => PACKS[t] ?? 'unsupported');
  view().mounts = 0;
  view().props = null;
});

describe('the language chip', () => {
  it('shows only once the page language is known', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    expect(screen.queryByTestId('browser-lang-chip')).toBeNull();
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: Français. Change language');
  });

  it('is not drawn on a phone that cannot translate', async () => {
    device.isDevice = false;
    await mount();
    await state({ state: 'skipped', source: 'fr', target: 'en' });
    expect(screen.queryByTestId('browser-lang-chip')).toBeNull();
  });

  it('shows the page language plain when the page is not translated', async () => {
    await mount();
    await state({ state: 'skipped', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: Français. Change language');
  });

  it('shows the plain chip for a page already in the reader\'s language', async () => {
    await mount();
    await loadPage('https://pub.com/en-page', 'en');
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: English. Change language');
  });

  it('shows the chip beside the Get line when the language pack is missing', async () => {
    packs.mockImplementation(async () => 'downloadable');
    await mount();
    await loadPage('https://pub.com/ja-page', 'ja');
    expect(await screen.findByText(/Get English on this phone/)).toBeTruthy();
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: 日本語. Change language');
  });

  it('speaks the language shown, not only the page language, and leaves the work to the bar', async () => {
    await mount();
    await state({ state: 'translating', source: 'fr', target: 'de' });
    const chip = screen.getByTestId('browser-lang-chip');
    expect(chip.props.accessibilityLabel).toBe('Page language: Français. Change language');
    expect(chip.props.accessibilityValue.text).toContain('Deutsch');
    expect(chip.props.accessibilityState).toMatchObject({ busy: false });
  });

  it('never offers a language with the page\'s own primary tag', async () => {
    const codes = (await pageLanguageOptions('zh-Hans', 'en')).map((o) => o.code);
    expect(codes.some((c) => c.startsWith('zh'))).toBe(false);
  });

  it('lists the original, the shown language, then app language, installed, downloadable; leaves out unsupported and the page language', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'de' });
    await open();
    expect(labels()).toEqual(['Français, Original', 'Deutsch', 'English', 'हिन्दी, Not on this phone yet', 'Español, Not on this phone yet']);
    expect(screen.getByTestId('browser-lang-original').props.accessibilityState.selected).toBe(false);
    expect(screen.getByTestId('browser-lang-de').props.accessibilityState.selected).toBe(true);
  });
});

describe('picking a language', () => {
  it('switches the target for an installed language without remounting', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-de')));
    expect(view().props.translation).toMatchObject({ target: 'de', enabled: true });
    expect(view().mounts).toBe(1);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('fetches a missing language once, and switches only after it arrives', async () => {
    let done!: (v: { status: string }) => void;
    prepare.mockReturnValue(new Promise((r) => (done = r)));
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-hi')));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith({ sourceLangCode: 'fr', targetLangCode: 'hi' });
    expect(screen.getByText('Getting हिन्दी for this phone')).toBeTruthy();
    expect(view().props.translation.target).toBe('en');
    await go('https://pub.com/next'); // the download runs on whatever page is open
    expect(screen.getByText('Getting हिन्दी for this phone')).toBeTruthy();
    await act(async () => done({ status: 'prepared' }));
    await waitFor(() => expect(view().props.translation.target).toBe('hi'));
    expect(view().mounts).toBe(1);
  });

  it('says it did not download and keeps the previous language', async () => {
    prepare.mockResolvedValue({ status: 'cancelled' });
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-hi')));
    expect(await screen.findByText("हिन्दी didn't download. Try again.")).toBeTruthy();
    expect(view().props.translation.target).toBe('en');
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityValue).toEqual({ text: 'English, translated on this phone' });
  });

  it('remounts when the app language was missing and its download finishes from the chip', async () => {
    packs.mockImplementation(async () => 'downloadable');
    prepare.mockResolvedValue({ status: 'prepared' });
    await mount();
    await loadPage('https://pub.com/ja-page', 'ja');
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-en')));
    await waitFor(() => expect(view().mounts).toBe(2));
    expect(screen.queryByText(/Get English on this phone/)).toBeNull();
  });

  it('turns translation back on when a language is fetched after Original', async () => {
    packs.mockImplementation(async () => 'downloadable');
    prepare.mockResolvedValue({ status: 'prepared' });
    await mount();
    await loadPage('https://pub.com/fr-page', 'fr');
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-original')));
    await waitFor(() => expect(view().props.translation.enabled).toBe(false));
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-en')));
    await waitFor(() => expect(view().mounts).toBe(2));
    expect(view().props.translation.enabled).toBe(true);
  });

  it('drops the Get line when another page opens, not when its own page does', async () => {
    packs.mockImplementation(async () => 'downloadable');
    await mount();
    await go('https://pub.com/before');
    await loadPage('https://pub.com/fr-page', 'fr'); // Android may say so before the view reports the address
    expect(await screen.findByText(/Get English on this phone/)).toBeTruthy();
    await go('https://pub.com/fr-page');
    await go('https://pub.com/fr-page#part');
    expect(screen.getByText(/Get English on this phone/)).toBeTruthy();
    await go('https://pub.com/next');
    expect(screen.queryByText(/Get English on this phone/)).toBeNull();
  });

  it('drops the Get line when another installed language is picked', async () => {
    packs.mockImplementation(async (_s: string, t: string) => (t === 'de' ? 'installed' : 'downloadable'));
    await mount();
    await loadPage('https://pub.com/fr-page', 'fr');
    expect(await screen.findByText(/Get English on this phone/)).toBeTruthy();
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-de')));
    await waitFor(() => expect(screen.queryByText(/Get English on this phone/)).toBeNull());
  });

  it('keeps the chip on a page whose pair the chosen language cannot do', async () => {
    packs.mockImplementation(async () => 'unsupported');
    await mount();
    await loadPage('https://pub.com/ja-page', 'ja');
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: 日本語. Change language');
  });

  it('Original turns translation off', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-original')));
    expect(view().props.translation.enabled).toBe(false);
  });

  it('carries the pick to the next page of the same browser', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-de')));
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/other', canGoBack: true, canGoForward: false }));
    expect(view().props.translation).toMatchObject({ target: 'de', enabled: true });
  });

  it('starts a new browser in the app language, whatever the last one picked', async () => {
    const first = await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-de')));
    expect(view().props.translation.target).toBe('de');
    await act(async () => first.unmount());
    view().props = null;
    await mount();
    await waitFor(() => expect(view().props?.translation?.target).toBe('en'));
  });

  it('Original holds for its page, and translation returns on the next page', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-original')));
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/story#x', canGoBack: true, canGoForward: false }));
    expect(view().props.translation.enabled).toBe(false);
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/next', canGoBack: true, canGoForward: false }));
    expect(view().props.translation.enabled).toBe(true);
  });
});

describe('load progress', () => {
  it('does not re-render the screen when a tick repeats what it already knows', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/story', canGoBack: true, canGoForward: false }));
    const before = view().renders;
    await act(async () => {
      for (let i = 0; i < 5; i++) view().props.onNavigation({ url: 'https://pub.com/story', canGoBack: true, canGoForward: false });
    });
    expect(view().renders).toBe(before);
  });
});

describe('the panels', () => {
  it('close on a tap outside, on the same button, and swap to the other button\'s panel', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-panel-scrim')));
    await waitFor(() => expect(screen.queryAllByRole('radio')).toHaveLength(0));
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-chip')));
    await waitFor(() => expect(screen.queryAllByRole('radio')).toHaveLength(0));
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-more')));
    await screen.findByTestId('browser-menu-reload');
    await waitFor(() => expect(screen.queryAllByRole('radio')).toHaveLength(0));
  });

  it('close first on the hardware back button', async () => {
    const BackHandler = require('react-native').BackHandler;
    const handlers: (() => boolean)[] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_e: string, h: () => boolean) => {
      handlers.push(h);
      return { remove: jest.fn() };
    }) as any);
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await open();
    await act(async () => void handlers[handlers.length - 1]());
    await waitFor(() => expect(screen.queryAllByRole('radio')).toHaveLength(0));
    spy.mockRestore();
  });

  it('keep the page out of reach of a screen reader while open, and label the scrim apart from Close', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-page', { includeHiddenElements: true }).props.importantForAccessibility).not.toBe('no-hide-descendants');
    await open();
    expect(screen.getByTestId('browser-page', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.getByTestId('browser-lang-panel-scrim').props.accessibilityLabel).toBe('Dismiss');
    expect(screen.getByTestId('browser-lang-panel').props.accessibilityViewIsModal).toBe(true);
  });
});

describe('the ••• panel', () => {
  const openMenu = async () => {
    await mount();
    await act(async () => fireEvent.press(screen.getByTestId('browser-more')));
    await screen.findByTestId('browser-menu-reload');
  };

  it('has no translation toggle and no Cancel row', async () => {
    await openMenu();
    expect(screen.queryByTestId('browser-menu-translation')).toBeNull();
    expect(screen.queryByTestId('browser-menu-cancel')).toBeNull();
    expect(screen.getByText('Reject optional cookies')).toBeTruthy();
  });

  it('drills into the cookie level and remounts for the new mode', async () => {
    await openMenu();
    await act(async () => fireEvent.press(screen.getByTestId('browser-menu-cookies')));
    expect(labels()).toEqual(['Use my default (Reject optional cookies)', 'Leave them to me', 'Reject optional cookies', 'Accept all cookies']);
    await act(async () => fireEvent.press(screen.getByTestId('browser-cookie-accept')));
    await waitFor(() => expect(view().props.consent).toBe('accept'));
  });

  it('asks before deleting, then wipes the site when the browser closes', async () => {
    const r = await (async () => {
      const x = await mount();
      await act(async () => fireEvent.press(screen.getByTestId('browser-more')));
      return x;
    })();
    await act(async () => fireEvent.press(await screen.findByTestId('browser-menu-delete')));
    expect(screen.getByText("You'll be signed out of pub.com.")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('browser-menu-delete-cancel')));
    expect(screen.getByTestId('browser-menu-reload')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('browser-menu-delete')));
    await act(async () => fireEvent.press(screen.getByTestId('browser-menu-delete-confirm')));
    r.unmount();
    await waitFor(() => expect(wipeSite()).toHaveBeenCalledWith('pub.com'));
  });
});

// Owner: while a page translates, and while the cloud sharpens it, the top bar says so beside the chip,
// the chip stays a plain language selector, and a blue sweep runs across the bar, on Lite phones too.
// Only Reduce Motion stills it.
describe('the top bar while translating', () => {
  const { useDisplayPrefsStore } = require('@/lib/stores/display-prefs-store');
  const { currentColors } = require('@/lib/theme/tokens');
  const g = globalThis as { _REANIMATED_IS_REDUCED_MOTION?: boolean };
  const layOut = () => fireEvent(screen.getByTestId('browser-translating-sweep'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 44 } } });
  const chipFrame = () => screen.getByTestId('browser-lang-chip').children[0] as any;

  afterEach(() => {
    useDisplayPrefsStore.setState({ liteMode: false });
    delete g._REANIMATED_IS_REDUCED_MOTION;
  });

  it('says Translating in place of the host, keeps the chip, and uses no status line', async () => {
    const announce = jest.spyOn(require('react-native').AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await mount();
    await state({ state: 'translating', source: 'fr', target: 'de' });
    expect(screen.getByTestId('browser-translating').props.children).toBe('Translating…');
    expect(screen.queryByTestId('browser-host')).toBeNull();
    expect(screen.getByLabelText('Translating…')).toBeTruthy();
    await state({ state: 'translating', source: 'fr', target: 'de' }); // a second batch says nothing more
    expect(announce.mock.calls.map((c) => c[0])).toEqual(['Translating to German']);
    expect(screen.getByTestId('browser-lang-chip')).toBeTruthy();
    expect(screen.getByTestId('browser-translating-sweep')).toBeTruthy();
    expect(screen.queryByTestId('browser-status')).toBeNull();

    await state({ state: 'done', source: 'fr', target: 'de' });
    expect(screen.queryByTestId('browser-translating')).toBeNull();
    expect(screen.queryByTestId('browser-translating-sweep')).toBeNull();
    expect(screen.getByTestId('browser-host').props.children).toBe('pub.com');
    announce.mockRestore();
  });

  it('runs the sweep on a Lite phone', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    await mount();
    await state({ state: 'translating', source: 'fr', target: 'de' });
    await act(async () => layOut());
    expect(screen.getByTestId('browser-translating-band')).toBeTruthy();
  });

  it.each(['translating', 'refining'])('holds the bar still under Reduce Motion while %s, and the word still says it', async (st) => {
    g._REANIMATED_IS_REDUCED_MOTION = true;
    await mount();
    await state({ state: st, source: 'fr', target: 'de' });
    await act(async () => layOut());
    expect(screen.queryByTestId('browser-translating-band')).toBeNull();
    expect(screen.queryByTestId('browser-sharpening-flow')).toBeNull();
    expect(screen.getByTestId('browser-translating')).toBeTruthy();
  });

  it('says Sharpening translation with the whole bar flowing while the cloud refines, and clears both when done', async () => {
    const announce = jest.spyOn(require('react-native').AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await mount();
    await state({ state: 'translating', source: 'fr', target: 'de' });
    await state({ state: 'refining', source: 'fr', target: 'de' });
    expect(screen.getByTestId('browser-translating').props.children).toBe('Sharpening translation…');
    // Owner: the whole bar flows now, stronger than the band that swept while it translated.
    await act(async () => layOut());
    expect(screen.queryByTestId('browser-translating-band')).toBeNull();
    expect(StyleSheetFlat(screen.getByTestId('browser-sharpening-flow').props.style).width).toBe(780);
    // The one translate glyph is the button that opens the info card.
    expect(within(screen.getByTestId('browser-info')).getByTestId('improving-translation', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('browser-host')).toBeNull();
    // Late hydration flips back and forth: each state is announced once per page, never per batch.
    await state({ state: 'translating', source: 'fr', target: 'de' });
    await state({ state: 'refining', source: 'fr', target: 'de' });
    expect(announce.mock.calls.map((c) => c[0])).toEqual(['Translating to German', 'Sharpening translation…']);
    await state({ state: 'done', source: 'fr', target: 'de' });
    expect(screen.queryByTestId('browser-translating')).toBeNull();
    expect(screen.queryByTestId('browser-translating-sweep')).toBeNull();
    expect(screen.getByTestId('browser-host').props.children).toBe('pub.com');
    announce.mockRestore();
  });

  it('draws the chip crimson with the engine glyph and no spinner while working and once translated', async () => {
    await mount();
    for (const st of ['translating', 'refining', 'done']) {
      await state({ state: st, source: 'fr', target: 'de' });
      expect(StyleSheetFlat(chipFrame().props.style).borderColor).toBe(currentColors().accentMark);
      expect(screen.getByTestId('browser-lang-engine-device')).toBeTruthy();
    }
  });
});

const StyleSheetFlat = (s: unknown) => require('react-native').StyleSheet.flatten(s);

// Cloud mode on the screen: the client's translatePageCloud is the faked network edge.
jest.mock('@/lib/llm/translate-page', () => ({
  TRANSLATE_MAX_ITEMS: 40,
  TRANSLATE_MAX_CHARS: 4000,
  translatePageCloud: jest.fn(async (t: string[]) => t.map((x) => `C:${x}`)),
}));
jest.mock('@/lib/llm/on-device-gate', () => ({ cloudAllowed: jest.fn(async () => true) }));

describe('cloud mode', () => {
  const cloud = () => jest.requireMock('@/lib/llm/translate-page').translatePageCloud as jest.Mock;
  const gate = () => jest.requireMock('@/lib/llm/on-device-gate').cloudAllowed as jest.Mock;
  beforeEach(() => {
    useBrowserSettingsStore.setState({ translationMode: 'hybrid' });
    cloud().mockClear();
    gate().mockResolvedValue(true);
  });

  it('offers every language ready, with no download mark, and a pick switches with no download', async () => {
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    expect(packs).not.toHaveBeenCalled();
    await open();
    expect(labels()).toContain('हिन्दी'); // not on the phone, still ready
    expect(labels().some((l) => /Not on this phone/.test(l ?? ''))).toBe(false);
    expect(screen.queryByText(/Getting/)).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-hi')));
    await waitFor(() => expect(view().props.translation.target).toBe('hi'));
    expect(prepare).not.toHaveBeenCalled();
  });

  // Owner: any page in the browser can be shown in any language, wherever it was opened from.
  it('offers every language on a page already in the app language, opened from anywhere', async () => {
    await renderInModal(<BrowserScreen url="https://pub.com/about" />);
    await loadPage('https://pub.com/about', 'en');
    expect(cloud()).not.toHaveBeenCalled();
    await open();
    expect(labels()).toContain('Deutsch');
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-de')));
    await waitFor(() => expect(view().props.translation).toMatchObject({ target: 'de', enabled: true }));
  });

  // Between a new page's navigation and its language reaching the host, the old page's chip used to stay
  // lit with no page language behind it: its panel opened with Original alone, the list filled seconds later.
  it('never shows a chip whose panel cannot list languages, between pages', async () => {
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/next', canGoBack: true, canGoForward: false }));
    expect(screen.queryByTestId('browser-lang-chip')).toBeNull();
    await loadPage('https://pub.com/next', 'de');
    await open();
    expect(labels()).toContain('हिन्दी');
  });

  it('a first batch at 38 of 40 keeps the chip translated and shows no error line', async () => {
    cloud().mockImplementationOnce(async (t: string[]) => t.map((x, i) => (i < 2 ? null : `C:${x}`)));
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await act(async () => {
      await view().props.translation.translate(Array.from({ length: 40 }, (_, i) => `t${i}`), 'fr', 'en');
      view().props.onTranslationState({ state: 'done', source: 'fr', target: 'en' });
    });
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityValue).toEqual({ text: 'English, translated in Private cloud' });
    expect(screen.queryByText("This page didn't translate.")).toBeNull();
  });

  it('a page whose batch fails shows the reason with Try again', async () => {
    cloud().mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'CloudTranslateError', reason: 'offline' }));
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await act(async () => {
      await view().props.translation.translate(['Bonjour'], 'fr', 'en').catch(() => {});
      view().props.onTranslationState({ state: 'error', source: 'fr', target: 'en' });
    });
    expect(await screen.findByText("You're offline. Showing the original.")).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    await go('https://pub.com/story');
    expect(screen.getByText('Try again')).toBeTruthy();
    await go('https://pub.com/next');
    expect(screen.queryByText('Try again')).toBeNull();
  });

  // The chip says where this page was translated, from the translator's per-page decision.
  const translated = async () => {
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    return screen.getByTestId('browser-lang-chip');
  };

  it('Original while lost article text waits to be asked again sends nothing more', async () => {
    cloud().mockResolvedValueOnce([null]);
    await translated();
    const tr = view().props.translation;
    expect(await tr.translate(['Bonjour'], 'fr', 'en', ['article'])).toEqual([{ draft: 'Bonjour' }]);
    const asked = tr.refine(['Bonjour'], 'fr', 'en', ['article']);
    await open();
    await act(async () => fireEvent.press(screen.getByTestId('browser-lang-original')));
    expect(await asked).toEqual([null]);
    expect(cloud()).toHaveBeenCalledTimes(1);
  });

  it('a page translated in Private cloud shows the cloud and says so', async () => {
    const chip = await translated();
    expect(screen.getByTestId('browser-lang-engine-cloud')).toBeTruthy();
    expect(screen.queryByTestId('browser-lang-engine-device')).toBeNull();
    expect(chip.props.accessibilityValue).toEqual({ text: 'English, translated in Private cloud' });
  });

  it('a page translated on the phone shows the phone', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'device' });
    const chip = await translated();
    expect(screen.getByTestId('browser-lang-engine-device')).toBeTruthy();
    expect(screen.queryByTestId('browser-lang-engine-cloud')).toBeNull();
    expect(chip.props.accessibilityValue).toEqual({ text: 'English, translated on this phone' });
  });

  it('On this phone processing translates on the phone, and the chip shows the phone', async () => {
    gate().mockResolvedValue(false);
    await translated();
    expect(screen.getByTestId('browser-lang-engine-device')).toBeTruthy();
    expect(cloud()).not.toHaveBeenCalled();
  });

  it('the original page shows no icon', async () => {
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'off', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-lang-chip')).toBeTruthy();
    expect(screen.queryByTestId('browser-lang-engine-cloud')).toBeNull();
    expect(screen.queryByTestId('browser-lang-engine-device')).toBeNull();
  });
});

// Owner: when a translation step lands, a scanner line sweeps the page once, drawn over the view,
// on Lite phones too; only Reduce Motion turns it off.
// Down for the first pass, up when the cloud's sharper text lands; once per page per step.
describe('the scanner line', () => {
  const { scanStep } = require('@/components/custom/browser/useBrowserScreen');
  const cloud = () => jest.requireMock('@/lib/llm/translate-page').translatePageCloud as jest.Mock;
  const g = globalThis as { _REANIMATED_IS_REDUCED_MOTION?: boolean };
  // The overlay is hidden from screen readers on purpose (the bar's words announce the state).
  const HIDDEN = { includeHiddenElements: true };
  const scans = () => ({ down: screen.queryAllByTestId('browser-page-scan-down', HIDDEN).length, up: screen.queryAllByTestId('browser-page-scan-up', HIDDEN).length });
  const { useDisplayPrefsStore } = require('@/lib/stores/display-prefs-store');
  beforeEach(() => {
    cloud().mockClear();
    useDisplayPrefsStore.setState({ liteMode: false });
  });
  afterEach(() => delete g._REANIMATED_IS_REDUCED_MOTION);

  it('sweeps down when the drafts land and up when the cloud text lands, once each per page', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'hybrid' });
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    expect(scans()).toEqual({ down: 0, up: 0 });
    await state({ state: 'refining', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 1, up: 0 });
    await act(async () => void (await view().props.translation.refine(['a'], 'fr', 'en', ['article'])));
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 0, up: 1 });
    // Late hydration runs both passes again: nothing new sweeps.
    const before = screen.getByTestId('browser-page-scan-up', HIDDEN);
    await state({ state: 'translating', source: 'fr', target: 'en' });
    await state({ state: 'refining', source: 'fr', target: 'en' });
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-page-scan-up', HIDDEN)).toBe(before);
    expect(scans()).toEqual({ down: 0, up: 1 });
    // A new page starts over.
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/next', canGoBack: true, canGoForward: false }));
    expect(scans()).toEqual({ down: 0, up: 0 });
  });

  it('sweeps no up when the refine keeps the drafts', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'hybrid' });
    cloud().mockImplementation(async (t: string[]) => t.map(() => null));
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'refining', source: 'fr', target: 'en' });
    await act(async () => void (await view().props.translation.refine(['a'], 'fr', 'en', ['article'])));
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 1, up: 0 });
    cloud().mockImplementation(async (t: string[]) => t.map((x) => `C:${x}`));
  });

  it('sweeps down once when the page is translated in one step, and never after an error', async () => {
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 1, up: 0 });
    expect(scanStep('translating', 'error', true, new Set())).toBeNull();
    expect(scanStep('refining', 'error', true, new Set(['down']))).toBeNull();
  });

  it('sweeps on a Lite phone too', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 1, up: 0 });
  });

  it('draws nothing under Reduce Motion', async () => {
    g._REANIMATED_IS_REDUCED_MOTION = true;
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(scans()).toEqual({ down: 0, up: 0 });
  });
});

// Owner: the translate glyph beside the chip (no "i"), once the page is translated, opens a card from behind the bar saying
// where the page was translated from and how. A tap on the card, its chevron or outside closes it.
describe('the translation info card', () => {
  const { useDisplayPrefsStore } = require('@/lib/stores/display-prefs-store');
  const openInfo = async () => act(async () => fireEvent.press(screen.getByTestId('browser-info')));

  it('shows the translate button only once the page is translating or translated, never on the original', async () => {
    await mount();
    await waitFor(() => expect(view().props).not.toBeNull());
    expect(screen.queryByTestId('browser-info')).toBeNull();
    await state({ state: 'detecting', source: 'fr', target: 'en' });
    expect(screen.queryByTestId('browser-info')).toBeNull();
    await state({ state: 'translating', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-info').props.accessibilityLabel).toBe('About this translation');
    await state({ state: 'done', source: 'fr', target: 'en' });
    expect(screen.getByTestId('browser-info')).toBeTruthy();
  });

  it('names the page language in the app language and says the phone keeps the page in device mode', async () => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await openInfo();
    expect(screen.getByText('Translated from French')).toBeTruthy();
    expect(screen.getByTestId('browser-info-device').props.children).toBe('This page is translated on your phone. Nothing from it leaves your phone.');
    expect(screen.getByText('Translations can make mistakes. Check the original for anything important.')).toBeTruthy();
    expect(screen.getByTestId('browser-info-close').props.accessibilityLabel).toBe('Close');
  });

  it('says what goes to Private cloud in Best quality', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'hybrid' });
    await mount();
    await loadPage('https://pub.com/story', 'fr');
    await state({ state: 'done', source: 'fr', target: 'en' });
    await openInfo();
    expect(screen.getByTestId('browser-info-cloud').props.children).toMatch(/^Your phone translates this page first\. .*Private cloud/);
  });

  it.each([
    ['the card', 'browser-info-card'],
    ['the chevron', 'browser-info-close'],
    ['outside', 'browser-info-panel-scrim'],
  ])('closes on a tap on %s', async (_w, id) => {
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await openInfo();
    expect(screen.getByTestId('browser-info-panel')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId(id)));
    await waitFor(() => expect(screen.queryByTestId('browser-info-panel')).toBeNull());
  });

  it('opens the same drawer with motion allowed, and the ••• menu still opens and closes', async () => {
    useDisplayPrefsStore.setState({ liteMode: false });
    await mount();
    await state({ state: 'done', source: 'fr', target: 'en' });
    await openInfo();
    expect(screen.getByTestId('browser-info-panel')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('browser-more')));
    expect(screen.queryByTestId('browser-info-panel')).toBeNull();
    expect(screen.getByTestId('browser-menu-reload')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('browser-menu-scrim')));
    await waitFor(() => expect(screen.queryByTestId('browser-menu')).toBeNull());
  });
});

// The page is not asked about again when translation comes back on, so what it settled must still stand.
it('after Original and back on, the page still translates the text it had left', async () => {
  await mount();
  await loadPage('https://pub.com/fr-page', 'fr');
  const translate = () => view().props.translation.translate(['Bonjour'], 'fr', 'en', ['other']);
  expect(await translate()).toEqual(['Bonjour']); // the fake phone echoes; null means it was never asked
  await open();
  await act(async () => fireEvent.press(screen.getByTestId('browser-lang-original')));
  expect(view().props.translation.enabled).toBe(false);
  await open();
  await act(async () => fireEvent.press(screen.getByTestId('browser-lang-en')));
  expect(view().props.translation.enabled).toBe(true);
  expect(view().mounts).toBe(1);
  expect(await translate()).toEqual(['Bonjour']);
});

it('a page that kept crashing is reported with a count only, and at most three times; a failed load is not', async () => {
  const sent = (jest.requireMock('@/lib/logger') as { default: { captureMessage: jest.Mock } }).default.captureMessage;
  await mount();
  await waitFor(() => expect(view().props).not.toBeNull());
  const fail = (crashed: boolean) => act(async () => view().props.onLoadError({ url: 'https://pub.com/secret', code: 0, description: 'x', crashed }));
  await fail(false);
  expect(sent).not.toHaveBeenCalled();
  for (let i = 0; i < 5; i++) await fail(true);
  expect(sent.mock.calls).toEqual([1, 2, 3].map((crashes) => ['Browser page kept crashing', { level: 'error', extra: { stage: 'page', crashes } }]));
});
