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
  const view: { props: any } = { props: null };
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
      R.useImperativeHandle(ref, () => ({ goBack: jest.fn(), goForward: jest.fn(), reload: jest.fn(), stop: jest.fn(), setTranslationEnabled: jest.fn() }));
      return null;
    }),
  };
});

const viewProps = () => (require('mera-news-browser') as any).__view.props;
const mount = async () =>
  await renderInModal(<BrowserScreen url="https://pub.com/story?x=1" publicationName="The Pub" sourceLanguage="de" translate="1" />);

jest.mock('@/components/custom/toast/ToastDeck', () => ({ __esModule: true, default: () => require('react').createElement(require('react-native').View, { testID: 'toast-deck' }) }));
// The browser screen hosts the toast deck; the real package pulls a native spec jest cannot parse.
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));

beforeAll(initI18nEn);

describe('BrowserScreen', () => {
  it('mounts its toast deck only once the modal has opened', async () => {
    await renderInModal(<BrowserScreen url="https://pub.com/story" />, { opened: false });
    expect(screen.queryByTestId('toast-deck')).toBeNull();
    await act(async () => finishOpening());
    expect(screen.getByTestId('toast-deck')).toBeTruthy();
  });

  it('draws the top bar and nothing else until there is something to say', async () => {
    await mount();
    for (const id of ['browser-close', 'browser-back', 'browser-forward', 'browser-more']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getByTestId('browser-host').props.children).toBe('pub.com');
    expect(screen.queryByTestId('browser-status')).toBeNull();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    expect(viewProps().handoffHosts).toEqual(['accounts.google.com']);
    expect(viewProps().translation).toBeDefined();
  });

  it('enables back and forward from the page, and shows one status line', async () => {
    await mount();
    await waitFor(() => expect(viewProps()).not.toBeNull());
    expect(screen.getByTestId('browser-back').props.accessibilityState.disabled).toBe(true);
    const { act } = require('@testing-library/react-native');
    await act(async () => viewProps().onNavigation({ url: 'https://pub.com/b', canGoBack: true, canGoForward: false }));
    expect(screen.getByTestId('browser-back').props.accessibilityState.disabled).toBe(false);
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
    await viewProps().onExternalUrl({ url: 'bankapp://pay', reason: 'scheme' });
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(JSON.parse(seen[0]!)).toMatchObject({ siteKey: 'pub.com', publicationName: 'The Pub' });
    expect(holdRestartAcrossPurchase).toHaveBeenCalledWith('browser-handoff');
    expect((holdRestartAcrossPurchase as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((Linking.openURL as jest.Mock).mock.invocationCallOrder[0]);
  });
});
