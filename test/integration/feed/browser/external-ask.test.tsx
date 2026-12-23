// A page that opens another app or starts a download without a tap is asked about in the top-bar
// panel; a real tap goes through as before. The native browser view and Linking are the faked edges.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Linking } from 'react-native';
import { renderInModal } from './nav';
import BrowserScreen from '@/components/custom/browser/BrowserScreen';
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
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children?: unknown }) => children }));
jest.mock('mera-news-browser', () => {
  const R = require('react');
  const view: { props: any; goBack: jest.Mock } = { props: null, goBack: jest.fn() };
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
      R.useImperativeHandle(ref, () => ({ goBack: view.goBack, goForward: jest.fn(), reload: jest.fn(), stop: jest.fn(), setTranslationEnabled: jest.fn() }));
      return null;
    }),
  };
});

const view = () => (require('mera-news-browser') as any).__view as { props: any; goBack: jest.Mock };
const open = jest.spyOn(Linking, 'openURL');
const external = (e: Record<string, unknown>) => act(async () => { await view().props.onExternalUrl(e); });

beforeAll(initI18nEn);
beforeEach(async () => {
  open.mockReset();
  open.mockResolvedValue(true as never);
  useBrowserSettingsStore.getState().reset();
  await renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" />);
  await waitFor(() => expect(view().props).not.toBeNull());
});

describe('asking before another app or a download', () => {
  it('names the App Store for a tap-less itms-apps link, Open hands off once, Not now does nothing', async () => {
    await external({ url: 'itms-apps://apps.apple.com/app/id1', reason: 'scheme', userGesture: false });
    expect(await screen.findByText('This page wants to open the App Store.')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByTestId('browser-ask-open')));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith('itms-apps://apps.apple.com/app/id1');
    expect(screen.queryByText('This page wants to open the App Store.')).toBeNull();

    await external({ url: 'whatsapp://send?text=hi', reason: 'scheme', userGesture: false });
    expect(await screen.findByText('This page wants to open WhatsApp.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('browser-ask-notnow')));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('This page wants to open WhatsApp.')).toBeNull();
  });

  it('a real tap proceeds with no panel', async () => {
    await external({ url: 'tel:+31201234567', reason: 'scheme', userGesture: true });
    await waitFor(() => expect(open).toHaveBeenCalledWith('tel:+31201234567'));
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
  });

  it('an older binary with no userGesture is asked', async () => {
    await external({ url: 'market://details?id=a.b', reason: 'scheme' });
    // iOS (jest's platform): Google Play is not named there (App Review 2.3.10).
    expect(await screen.findByText('This page wants to open another app.')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });

  it('asks about a download without a tap, and for an unknown scheme says another app', async () => {
    await external({ url: 'https://pub.com/a.pdf', reason: 'download', userGesture: false });
    expect(await screen.findByText('This page wants to download a file.')).toBeTruthy();
    expect(screen.getByText('Download')).toBeTruthy();
    await external({ url: 'foo://x', reason: 'scheme', userGesture: false });
    expect(await screen.findByText('This page wants to open another app.')).toBeTruthy();
  });

  it('a second ask replaces the first', async () => {
    await external({ url: 'whatsapp://send', reason: 'scheme', userGesture: false });
    await external({ url: 'mailto:a@b.c', reason: 'scheme', userGesture: false });
    expect(await screen.findByText('This page wants to open your email app.')).toBeTruthy();
    expect(screen.queryByText('This page wants to open WhatsApp.')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('browser-ask-open')));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith('mailto:a@b.c');
  });

  it('back closes the panel before the page goes back, and navigation clears the ask', async () => {
    await external({ url: 'whatsapp://send', reason: 'scheme', userGesture: false });
    await screen.findByText('This page wants to open WhatsApp.');
    await act(async () => fireEvent.press(screen.getByTestId('browser-back')));
    expect(screen.queryByText('This page wants to open WhatsApp.')).toBeNull();
    expect(view().goBack).not.toHaveBeenCalled();

    await act(async () => view().props.onNavigation({ url: 'https://pub.com/other', canGoBack: true, canGoForward: false }));
    await external({ url: 'whatsapp://send', reason: 'scheme', userGesture: false });
    await screen.findByText('This page wants to open WhatsApp.');
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/next', canGoBack: true, canGoForward: false }));
    expect(screen.queryByText('This page wants to open WhatsApp.')).toBeNull();
  });

  it('after Not now the same page cannot ask again; a new page can', async () => {
    await external({ url: 'itms-apps://apps.apple.com/app/id1', reason: 'scheme', userGesture: false });
    await act(async () => fireEvent.press(await screen.findByTestId('browser-ask-notnow')));
    await external({ url: 'itms-apps://apps.apple.com/app/id1', reason: 'scheme', userGesture: false });
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
    expect(open).not.toHaveBeenCalled();
    await external({ url: 'tel:+31201234567', reason: 'scheme', userGesture: true });
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    await act(async () => view().props.onNavigation({ url: 'https://pub.com/next', canGoBack: true, canGoForward: false }));
    await external({ url: 'whatsapp://send', reason: 'scheme', userGesture: false });
    expect(await screen.findByText('This page wants to open WhatsApp.')).toBeTruthy();
  });

  it('a tap-less Google sign-in handoff says sign in, not another app', async () => {
    await external({ url: 'https://accounts.google.com/o/oauth2/auth', reason: 'handoff', userGesture: false });
    expect(await screen.findByText('This page wants to sign you in with Google.')).toBeTruthy();
  });

  it('never hands file:, content: or intent: to Linking, tap or not', async () => {
    for (const url of ['file:///etc/hosts', 'content://x/y', 'intent://scan#Intent;end']) {
      await external({ url, reason: 'scheme', userGesture: true });
      await external({ url, reason: 'scheme', userGesture: false });
    }
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('Global Privacy Control reaches the view', () => {
  it('is off by default', async () => {
    expect(view().props.globalPrivacyControl).toBe(false);
  });

  it('is on in the view when the setting is on', async () => {
    useBrowserSettingsStore.setState({ gpc: true });
    await renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" />);
    await waitFor(() => expect(view().props.globalPrivacyControl).toBe(true));
  });
});

describe('safety protections reach the view', () => {
  it('all on by default, the view gets the four it knows', () => {
    expect(view().props.protections).toEqual({ permissions: true, motionSensors: true, dialogLimit: true, httpsUpgrade: true });
  });

  it('a switch turned off is false in the view', async () => {
    useBrowserSettingsStore.getState().setProtection('permissions', false);
    useBrowserSettingsStore.getState().setProtection('httpsUpgrade', false);
    await renderInModal(<BrowserScreen url="https://pub.com/story" publicationName="The Pub" />);
    await waitFor(() => expect(view().props.protections).toEqual({ permissions: false, motionSensors: true, dialogLimit: true, httpsUpgrade: false }));
  });
});

describe('Ask before a page opens another app turned off', () => {
  beforeEach(() => {
    useBrowserSettingsStore.getState().setProtection('askBeforeOpen', false);
  });

  it('a tap-less app launch and download proceed with no panel', async () => {
    await external({ url: 'whatsapp://send?text=hi', reason: 'scheme', userGesture: false });
    await waitFor(() => expect(open).toHaveBeenCalledWith('whatsapp://send?text=hi'));
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
    await external({ url: 'market://details?id=a.b', reason: 'scheme' });
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
  });

  it('intent:, file: and content: are still blocked', async () => {
    for (const url of ['file:///etc/hosts', 'content://x/y', 'intent://scan#Intent;end']) {
      await external({ url, reason: 'scheme', userGesture: false });
    }
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByTestId('browser-ask-open')).toBeNull();
  });
});
