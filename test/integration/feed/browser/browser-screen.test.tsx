// The browser screen: the approved controls, and a handoff to another app.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';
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

  it('opens the menu with its storage line', async () => {
    await mount();
    fireEvent.press(screen.getByTestId('browser-more'));
    expect(await screen.findByTestId('browser-menu-delete')).toBeTruthy();
    expect(screen.getByTestId('browser-menu-storage').props.children).toBe('Cleared when you close this page');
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
