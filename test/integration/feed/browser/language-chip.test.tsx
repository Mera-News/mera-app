// The language chip and the two expanding panels. Fakes sit at the module edge: the native
// translator (expo-translate-text), the pack questions (lang-packs) and the browser view.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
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
jest.mock('@/lib/lang-packs', () => ({ __esModule: true, langPackStatus: jest.fn(), detectLanguage: jest.fn() }));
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

const device = jest.requireMock('expo-device') as { isDevice: boolean };
const prepare = jest.requireMock('expo-translate-text').onPrepareTranslation as jest.Mock;
const packs = jest.requireMock('@/lib/lang-packs').langPackStatus as jest.Mock;
const wipeSite = () => (require('mera-news-browser') as any).wipeSite as jest.Mock;
const view = () => (require('mera-news-browser') as any).__view as { props: any; mounts: number };

// From French: German is on the phone, Spanish and Hindi are not, Japanese cannot be done.
const PACKS: Record<string, string> = { en: 'installed', de: 'installed', es: 'downloadable', hi: 'downloadable' };
const labels = () => screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel);

const mount = () => render(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" sourceLanguage="fr" translate="1" />);
const state = async (e: { state: string; source?: string; target: string }) => {
  await waitFor(() => expect(view().props).not.toBeNull());
  await act(async () => view().props.onTranslationState(e));
};
const open = async () => {
  await act(async () => fireEvent.press(screen.getByTestId('browser-lang-chip')));
  await waitFor(() => expect(screen.getAllByRole('radio').length).toBeGreaterThan(1));
};

beforeAll(initI18nEn);
beforeEach(() => {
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
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: English. Change language');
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
    expect(screen.getByTestId('browser-lang-chip').props.accessibilityLabel).toBe('Page language: English. Change language');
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
    await mount();
    await waitFor(() => expect(view().props?.translation?.target).toBe('en'));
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
