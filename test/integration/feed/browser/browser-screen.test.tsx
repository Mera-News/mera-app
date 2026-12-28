// The browser screen: the approved controls, and a handoff to another app.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AppState, Linking, Platform, StyleSheet } from 'react-native';
import { finishOpening, renderInModal } from './nav';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
import { getSetting } from '@/lib/database/services/setting-service';
import { BROWSER_RESUME_KEY } from '@/lib/browser/site-keep';
import { holdRestartAcrossPurchase } from '@/lib/subscriptions/subscribe-flow';
import { initI18nEn } from '@/test/helpers';
import { router } from 'expo-router';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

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
jest.mock('mera-news-browser', () => {
  const R = require('react');
  const view: { props: any; handle: any } = { props: null, handle: { goBack: jest.fn(), goForward: jest.fn(), reload: jest.fn(), stop: jest.fn(), setTranslationEnabled: jest.fn() } };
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
      R.useImperativeHandle(ref, () => view.handle);
      return null;
    }),
  };
});

const viewHandle = () => (require('mera-news-browser') as any).__view.handle;
const viewProps = () => (require('mera-news-browser') as any).__view.props;
const mount = async () =>
  await renderInModal(<BrowserScreen url="https://pub.com/story?x=1" publicationName="The Pub" sourceLanguage="de" />);

jest.mock('@/components/custom/toast/ToastDeck', () => ({ __esModule: true, default: () => require('react').createElement(require('react-native').View, { testID: 'toast-deck' }) }));
// The browser screen hosts the toast deck; the real package pulls a native spec jest cannot parse.
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));

beforeAll(initI18nEn);

// Owner: one back, top left, for the button, the leading-edge swipe and Android's back: the page's
// history first, then out of the browser.
describe('going back', () => {
  const swipe = (translationX: number) =>
    act(() =>
      fireGestureHandler(getByGestureTestId('browser-edge-swipe'), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: 0 },
        { state: State.ACTIVE, translationX },
        { state: State.END, translationX },
      ]),
    );
  let leave: jest.SpyInstance;
  beforeEach(() => {
    leave = jest.spyOn(router, 'back').mockImplementation(() => undefined);
    viewHandle().goBack.mockClear();
  });
  afterEach(() => leave.mockRestore());

  const navigated = async () => {
    await waitFor(() => expect(viewProps()).not.toBeNull());
    await act(async () => viewProps().onNavigation({ url: 'https://pub.com/b', canGoBack: true, canGoForward: false }));
  };

  it('leaves the browser from the first page', async () => {
    await mount();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    fireEvent.press(screen.getByTestId('browser-back'));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(viewHandle().goBack).not.toHaveBeenCalled();
  });

  it('goes back a page first when the site has history', async () => {
    await mount();
    await navigated();
    fireEvent.press(screen.getByTestId('browser-back'));
    expect(viewHandle().goBack).toHaveBeenCalledTimes(1);
    expect(leave).not.toHaveBeenCalled();
  });

  it('does the same on a swipe from the left edge, and ignores a short one', async () => {
    await mount();
    await navigated();
    await swipe(30);
    expect(viewHandle().goBack).not.toHaveBeenCalled();
    await swipe(90);
    expect(viewHandle().goBack).toHaveBeenCalledTimes(1);
    expect(leave).not.toHaveBeenCalled();
  });

  it('closes an open panel before anything else', async () => {
    await mount();
    await navigated();
    fireEvent.press(screen.getByTestId('browser-more'));
    expect(await screen.findByTestId('browser-menu-delete')).toBeTruthy();
    fireEvent.press(screen.getByTestId('browser-back'));
    expect(viewHandle().goBack).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });
});

// The native view paints black before the page's first layout: the app's own background and a thin line cover it.
describe('opening a site', () => {
  const load = (progress: number, loading = true) =>
    act(async () => viewProps().onNavigation({ url: 'https://pub.com/story?x=1', loading, progress, canGoBack: false, canGoForward: false }));
  const lineWidth = () => screen.getByTestId('browser-load-line', { includeHiddenElements: true }).props.style.width;
  const cover = () => screen.queryByTestId('browser-load-cover', { includeHiddenElements: true });

  it('shows the progress line until the page is drawn', async () => {
    await mount();
    await waitFor(() => expect(cover()).not.toBeNull());
    await load(0.1);
    expect(lineWidth()).toBe('10%');
    await load(0.5);
    expect(lineWidth()).toBe('50%');
    await load(0.7);
    expect(cover()).toBeNull();
    // Later pages keep the old one on screen while they load: no cover again.
    await load(0.1);
    expect(cover()).toBeNull();
  });

  it('gives way to a load error', async () => {
    await mount();
    await waitFor(() => expect(cover()).not.toBeNull());
    await act(async () => viewProps().onLoadError({ crashed: false }));
    expect(cover()).toBeNull();
  });
});

describe('BrowserScreen', () => {
  it('mounts its toast deck only once the modal has opened', async () => {
    await renderInModal(<BrowserScreen url="https://pub.com/story" />, { opened: false });
    expect(screen.queryByTestId('toast-deck')).toBeNull();
    await act(async () => finishOpening());
    expect(screen.getByTestId('toast-deck')).toBeTruthy();
  });

  it('draws the top bar and nothing else until there is something to say', async () => {
    await mount();
    for (const id of ['browser-back', 'browser-more']) expect(screen.getByTestId(id)).toBeTruthy();
    // Owner: one back, no close and no forward.
    for (const id of ['browser-close', 'browser-forward']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId('browser-host').props.children).toBe('pub.com');
    expect(screen.queryByTestId('browser-status')).toBeNull();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    expect(viewProps().handoffHosts).toEqual(['accounts.google.com']);
    expect(viewProps().translation).toBeDefined();
  });

  it('shows one status line', async () => {
    await mount();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    await act(async () => viewProps().onPopupBlocked({ url: 'https://ads.example' }));
    expect(screen.getByTestId('browser-status')).toBeTruthy();
    expect(screen.getByText('Blocked a pop-up')).toBeTruthy();
  });

  // Owner: a message comes down over the page as the menu does. It must never move or resize the page.
  describe('a message', () => {
    const HIDDEN = { includeHiddenElements: true };
    // What takes room in the screen's column: a view laid over the others does not.
    const inFlow = () =>
      (screen.getByTestId('browser-screen').children as any[])
        .filter((c) => c.props.testID !== 'toast-deck' && StyleSheet.flatten(c.props.style)?.position !== 'absolute') // the deck is in its own window
        .map((c) => c.props.testID);
    const status = () => screen.queryByTestId('browser-status', HIDDEN);
    const say = async (name: 'onPopupBlocked' | 'onLoadError' = 'onPopupBlocked') => {
      await waitFor(() => expect(viewProps()).not.toBeNull());
      await act(async () => viewProps()[name]({ url: 'https://ads.example', crashed: false }));
      expect(status()).toBeTruthy();
    };
    const swipe = (translationY: number) =>
      act(() =>
        fireGestureHandler(getByGestureTestId('browser-status-swipe'), [
          { state: State.BEGAN, translationY: 0 },
          { state: State.ACTIVE, translationY: 0 },
          { state: State.ACTIVE, translationY },
          { state: State.END, translationY },
        ]),
      );

    it('lies over the page and never moves it, announces itself, and traps no screen reader', async () => {
      await mount();
      expect(inFlow()).toEqual(['browser-bar', 'browser-page']);
      await say();
      expect(inFlow()).toEqual(['browser-bar', 'browser-page']);
      expect(status()!.props.accessibilityLiveRegion).toBe('polite');
      const layer = screen.getByTestId('browser-status-layer');
      expect(layer.props.pointerEvents).toBe('box-none'); // the page takes every touch outside the strip
      expect(screen.queryByTestId('browser-status-card-scrim', HIDDEN)).toBeNull();
      expect(screen.getByTestId('browser-status-card').props.accessibilityViewIsModal).toBeFalsy();
      expect(screen.getByTestId('browser-page')).toBeTruthy(); // still in reach of a screen reader
    });

    it('goes by itself after three seconds', async () => {
      await mount();
      await waitFor(() => expect(viewProps()).not.toBeNull());
      jest.useFakeTimers();
      try {
        await say();
        await act(async () => jest.advanceTimersByTime(2900));
        expect(status()).toBeTruthy();
        await act(async () => jest.advanceTimersByTime(200));
        expect(status()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('that stays keeps its action, and goes with a swipe up or a screen reader\'s Dismiss', async () => {
      await mount();
      viewHandle().reload.mockClear();
      await say('onLoadError');
      await act(async () => fireEvent.press(screen.getByTestId('browser-status-action')));
      expect(viewHandle().reload).toHaveBeenCalledTimes(1);
      expect(status()).toBeNull();

      await say('onLoadError');
      await swipe(12); // down
      expect(status()).toBeTruthy();
      await swipe(-30);
      expect(status()).toBeNull();

      await say('onLoadError');
      const words = screen.getByText("This page didn't load.");
      expect(words.props.accessibilityActions).toEqual([{ name: 'dismiss', label: 'Dismiss' }]);
      await act(async () => fireEvent(words, 'accessibilityAction', { nativeEvent: { actionName: 'dismiss' } }));
      expect(status()).toBeNull();
      expect(viewHandle().reload).toHaveBeenCalledTimes(1);
    });

    // The view's events in the order the engines send them. iOS (measured on WebKit): a failed load puts the
    // address back before the error, and only a progress tick follows. Android: the error comes in the middle.
    describe('about one page', () => {
      type Tick = [path: string, loading: boolean, progress: number];
      const nav = async (...ticks: Tick[]) => {
        for (const [path, loading, progress] of ticks)
          await act(async () => viewProps().onNavigation({ url: path && `https://pub.com${path}`, loading, progress, canGoBack: true, canGoForward: false }));
      };
      const fails = () => act(async () => viewProps().onLoadError({ url: 'https://pub.com/dead', crashed: false }));
      const DONE = (path: string): Tick => [path, false, 1];
      const open = async () => {
        await mount();
        await waitFor(() => expect(viewProps()).not.toBeNull());
        await nav(['/a', true, 0.1], DONE('/a'));
      };
      const os = Platform.OS;
      afterEach(() => { Platform.OS = os; });

      it.each<[string, Tick[]]>([
        ['another page', [['/c', true, 0.1]]],
        ['the same link again', [['/dead', true, 0.1]]],
      ])('iOS: a load error outlives its own load, a hash change and a reload, and goes with %s', async (_n, next) => {
        await open();
        await nav(['/a', false, 0.1], ['/dead', true, 0.1], ['/a', false, 0.1]);
        await fails();
        await nav(DONE('/a'), DONE('/a#part'), ['/a', true, 0.1], DONE('/a'));
        expect(status()).toBeTruthy();
        await nav(...next);
        expect(status()).toBeNull();
      });

      it('iOS: a page cut off half way, with no event after its error, loses it on the next page', async () => {
        await open();
        await nav(['/dead', true, 0.1], DONE('/dead'));
        await fails();
        expect(status()).toBeTruthy();
        await nav(['/c', true, 0.1]);
        expect(status()).toBeNull();
      });

      it('iOS: a first page that never loaded keeps its error through the empty address', async () => {
        await mount();
        await waitFor(() => expect(viewProps()).not.toBeNull());
        await nav(['/dead', true, 0.1], ['', false, 0.1]);
        await fails();
        await nav(['', false, 1]);
        expect(status()).toBeTruthy();
      });

      it.each<[string, Tick[], Tick[]]>([
        ['after the load began', [['/a', false, 0.1], ['/dead', true, 0]], [['/dead', true, 0.8], DONE('/dead')]],
        ['before the load began', [['/a', false, 0.1]], [['/a', false, 0.3], ['/dead', true, 0], DONE('/dead')]],
        ['before a redirect shows', [['/go', true, 0]], [['/go', true, 0.3], ['/dead', true, 0.8], DONE('/dead')]],
      ])('Android: a load error that comes %s outlives its own load and goes with the way back', async (_n, before, after) => {
        Platform.OS = 'android';
        await open();
        await nav(...before);
        await fails();
        await nav(...after, DONE('/dead'));
        expect(status()).toBeTruthy();
        await nav(['/a', true, 0]);
        expect(status()).toBeNull();
      });

      it('"Finished subscribing?" stays on the next page', async () => {
        const listen = jest.spyOn(AppState, 'addEventListener');
        jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
        await renderInModal(<BrowserScreen url="https://pub.com/a" publicationName="The Pub" purpose="subscribe" />);
        await waitFor(() => expect(viewProps()).not.toBeNull());
        await act(async () => { await viewProps().onExternalUrl({ url: 'bankapp://pay', reason: 'scheme', userGesture: true }); });
        await act(async () => listen.mock.calls.forEach(([, cb]) => (cb as (s: string) => void)('active')));
        expect(screen.getByText('Finished subscribing?')).toBeTruthy();
        await nav(['/b', true, 0.1], DONE('/b'));
        expect(screen.getByText('Finished subscribing?')).toBeTruthy();
        listen.mockRestore();
      });
    });

    it('lies under an open drawer, out of a screen reader\'s reach, and is there again when it closes', async () => {
      await mount();
      await say('onLoadError');
      await act(async () => fireEvent.press(screen.getByTestId('browser-more')));
      const layers = (screen.getByTestId('browser-screen').children as any[]).map((c) => c.props.testID ?? '');
      expect(layers.indexOf('browser-status-layer')).toBeLessThan(layers.indexOf('browser-menu-layer'));
      expect(screen.queryByTestId('browser-status')).toBeNull();
      expect(status()).toBeTruthy();
      await act(async () => fireEvent.press(screen.getByTestId('browser-menu-scrim')));
      expect(screen.queryByTestId('browser-menu')).toBeNull();
      expect(screen.getByTestId('browser-status')).toBeTruthy();
    });
  });

  it('opens the menu with its storage line', async () => {
    await mount();
    fireEvent.press(screen.getByTestId('browser-more'));
    expect(await screen.findByTestId('browser-menu-delete')).toBeTruthy();
    expect(screen.getByTestId('browser-menu-storage').props.children).toBe('Mera News keeps sign-ins for sites you subscribe to or prefer. Others are cleared 7 days after your last visit.');
    expect(viewProps().container).toEqual({ kind: 'site', key: 'pub.com' });
    expect(screen.queryByTestId('browser-menu-translation')).toBeNull();
  });

  it('says a site is kept when it opens without a publication but is kept for one', async () => {
    const { setSetting } = require('@/lib/database/services/setting-service');
    const { BROWSER_KEPT_SITES_KEY } = require('@/lib/browser/site-keep');
    const { useStarredPublicationsStore } = require('@/components/custom/cards/starred-publications');
    useStarredPublicationsStore.setState({ names: new Set(['the pub']) });
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'pub.com': ['the pub'] }));
    await renderInModal(<BrowserScreen url="https://pub.com/other" />);
    await waitFor(() => expect(viewProps()?.container).toEqual({ kind: 'site', key: 'pub.com' }));
    fireEvent.press(screen.getByTestId('browser-more'));
    expect((await screen.findByTestId('browser-menu-storage')).props.children).toBe('Kept because you prefer The Pub');
    useStarredPublicationsStore.setState({ names: new Set() });
    await setSetting(BROWSER_KEPT_SITES_KEY, '{}');
  });

  it('writes the resume record and holds the restart before leaving for another app', async () => {
    const seen: (string | null)[] = [];
    jest.spyOn(Linking, 'openURL').mockImplementation(async (): Promise<any> => {
      seen.push(await getSetting(BROWSER_RESUME_KEY));
      return true;
    });
    await mount();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    await viewProps().onExternalUrl({ url: 'bankapp://pay', reason: 'scheme', userGesture: true });
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(JSON.parse(seen[0]!)).toMatchObject({ siteKey: 'pub.com', publicationName: 'The Pub' });
    expect(holdRestartAcrossPurchase).toHaveBeenCalledWith('browser-handoff');
    expect((holdRestartAcrossPurchase as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((Linking.openURL as jest.Mock).mock.invocationCallOrder[0]);
  });

  it('a tap-less scheme handoff writes the resume record and holds the restart only after Open', async () => {
    const seen: (string | null)[] = [];
    jest.spyOn(Linking, 'openURL').mockImplementation(async (): Promise<any> => {
      seen.push(await getSetting(BROWSER_RESUME_KEY));
      return true;
    });
    (holdRestartAcrossPurchase as jest.Mock).mockClear();
    await mount();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    await act(async () => { await viewProps().onExternalUrl({ url: 'bankapp://pay', reason: 'scheme', userGesture: false }); });
    expect(seen).toHaveLength(0);
    expect(holdRestartAcrossPurchase).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(await screen.findByTestId('browser-ask-open')));
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(JSON.parse(seen[0]!)).toMatchObject({ siteKey: 'pub.com', publicationName: 'The Pub' });
    expect(holdRestartAcrossPurchase).toHaveBeenCalledWith('browser-handoff');
  });
});
