// The For You tab on Free: the locked screen, its loading state, the Try / Enable buttons and the fact
// routes. Real stores, real trial client over the mock backend; faked: the pager (TabPages, heavy),
// its two pages, and the router.
import { resetPageOrders, usePageOrderStore } from '@/lib/navigation/page-order';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import React from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import FeedMeraProtocolRoute from '@/app/logged-in/app_container/feed/mera-protocol';
import { useCurrentSurface } from '@/components/custom/nav/current-surface';
import { tabForSurface, type SurfaceId } from '@/components/custom/nav/page-registry';
import FeedPages from '@/components/custom/feed/FeedPages';
import MeraAiRouteGate from '@/components/custom/for-you/locked/MeraAiRouteGate';
import { consumePendingPage, resetPendingPage, usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import { clearAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { resetEntitlementSyncState } from '@/lib/subscription/entitlement-sync';
import { PAYWALL_ROUTE } from '@/lib/subscription/mera-ai-navigation';
import { hydrateMeraAi, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { placeDownloadedModel, resetFileSystem } from '@/test/helpers/fs';
import { installOnDeviceLlm } from '@/test/helpers/on-device-llm';
import { http, HttpResponse, initI18nEn, server, setScenario, signInFixtureAccount } from '@/test/helpers';

jest.mock('expo-router', () => ({
  __esModule: true,
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    dismissAll: jest.fn(),
    canDismiss: jest.fn(() => false),
  },
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => undefined, isFocused: () => true }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/components/custom/config-mera/MeraProtocolSettingsScreen', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/nav/TabPages', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: () => <View testID="tab-pages" /> };
});
jest.mock('@/components/custom/feed/FeedPage', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/you/ProfileHub', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/feed/FeedHeaderProgress', () => ({ __esModule: true, default: () => null }));

const mockDeviceCheckToken = jest.fn(async (): Promise<string | null> => null);
jest.mock('@/modules/mera-device-attest', () => ({
  ...jest.requireActual('@/modules/mera-device-attest'),
  deviceCheckToken: () => mockDeviceCheckToken(),
}));

// expo-device as the setup mocks it, plus a model id the test sets (none: today's answer, allowed).
let mockModelId: string | null = null;
jest.mock('expo-device', () => ({ isDevice: true, osVersion: '18.0', get modelId() { return mockModelId; } }));
jest.mock('expo-file-system', () => require('@/test/helpers/fs').fileSystemModule);
jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);

jest.setTimeout(30_000);

const insets = (bottom: number) => ({ top: 59, left: 0, right: 0, bottom });

function setAccess(tier: string | null, trial: { eligible: boolean } | null) {
  // The screen asks the server on mount, so the mock backend answers the same as the store.
  setScenario({ trial: trial ? (trial.eligible ? 'eligible' : 'used') : 'off', tier: (tier ?? 'none') as 'none' });
  useSubscriptionStore.setState({
    serverTier: tier,
    trialOffer: trial ? { eligible: trial.eligible, days: 30, endsAt: null } : null,
  });
}

beforeAll(async () => {
  await initI18nEn();
});

beforeEach(async () => {
  mockModelId = 'iPhone18,3';
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
  resetEntitlementSyncState();
  resetPendingPage();
  clearAppSheet();
  (router.push as jest.Mock).mockClear();
  (router.navigate as jest.Mock).mockClear();
  await signInFixtureAccount();
});

describe('locked For You motion modes', () => {
  afterEach(() => useDisplayPrefsStore.setState({ liteMode: false }));

  it('draws the stage and narration when motion is allowed', async () => {
    useDisplayPrefsStore.setState({ liteMode: false });
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await waitFor(() => expect(view.getByTestId('feed-locked-stage', { includeHiddenElements: true })).toBeTruthy());
    expect(view.getByTestId('feed-locked-narration')).toBeTruthy();
    expect(view.queryByTestId('feed-locked-still')).toBeNull();
  });

  it('draws a static list and no stage when motion is off', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await waitFor(() => expect(view.getByTestId('feed-locked-still')).toBeTruthy());
    expect(view.getByText('Mera reads the news for you')).toBeTruthy();
    expect(view.getByText('You can talk to Mera AI')).toBeTruthy();
    expect(view.queryByTestId('feed-locked-stage', { includeHiddenElements: true })).toBeNull();
    expect(view.queryByTestId('feed-locked-narration')).toBeNull();
  });
});

describe('For You while Mera AI is off', () => {
  afterEach(() => useDisplayPrefsStore.setState({ liteMode: false }));

  it('shows the lock and no For You header', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    expect(view.getByTestId('feed-locked')).toBeTruthy();
    expect(view.queryByTestId('tab-pages')).toBeNull();
    expect(view.queryByTestId('feed-pages')).toBeNull();
    // No plan is not "switched off": the Try screen stays.
    expect(view.queryByTestId('feed-locked-switch')).toBeNull();
  });

  it('shows loading, never the lock, while the access is unknown', async () => {
    const view = await render(<FeedPages />);
    expect(view.getByTestId('feed-locked-loading')).toBeTruthy();
    expect(view.queryByTestId('feed-locked')).toBeNull();
  });

  it('shows the feed pages (and no lock) while Mera AI is on', async () => {
    setAccess('individual', null);
    const view = await render(<FeedPages />);
    expect(view.getByTestId('tab-pages')).toBeTruthy();
    expect(view.queryByTestId('feed-locked')).toBeNull();
  });

  it.each([
    ['the trial is on offer', true, 'Try Mera AI free for 30 days'],
    ['there is no trial', false, 'Enable Mera AI'],
  ])('says nothing but the picture, two buttons and the phone link when %s', async (_name, eligible, main) => {
    useDisplayPrefsStore.setState({ liteMode: true }); // the still picture: two lines instead of the loop
    setAccess('none', { eligible });
    const view = await render(<FeedPages />);
    await waitFor(() => view.getByTestId('feed-locked-on-phone'));
    expect(view.getAllByText(/./).map((n) => n.props.children)).toEqual([
      'Mera reads the news for you',
      'You can talk to Mera AI',
      main,
      "No, I'll use the free version",
      'Run on this phone (Beta)',
    ]);
  });

  it.each([
    ['a phone with a home indicator', 34, '18.6'],
    ['an iPhone SE on iOS 26, where the floating bar takes as much', 0, '26.4'],
  ])('lands with its buttons where they stay, before the tab bar is in the safe area: %s', async (_phone, bottom, version) => {
    setAccess('none', { eligible: true });
    Object.assign(Platform, { Version: version }); // jest's Platform has none
    const window = jest.replaceProperty(jest.requireMock('react-native-safe-area-context'), 'initialWindowMetrics', { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: insets(bottom) });
    const inTab = (inset: number) => (
      <SafeAreaInsetsContext.Provider value={insets(inset)}>
        <FeedPages />
      </SafeAreaInsetsContext.Provider>
    );
    const view = await render(inTab(bottom));
    const endSpace = () => StyleSheet.flatten(view.getByTestId('feed-locked-scroll').props.contentContainerStyle).paddingBottom;
    const first = endSpace();
    await view.rerender(inTab(83)); // the tab's own safe area, bar included, lands after its first layout
    window.restore();
    Object.assign(Platform, { Version: undefined });
    expect(endSpace()).toBe(83 + 8);
    expect(first).toBe(83 + 8);
  });

  it('offers Enable Mera AI once the trial is used, and it opens the paywall', async () => {
    setAccess('none', { eligible: false });
    const view = await render(<FeedPages />);
    expect(view.queryByTestId('feed-locked-try')).toBeNull();
    await fireEvent.press(view.getByTestId('feed-locked-enable'));
    expect(router.push).toHaveBeenCalledWith(PAYWALL_ROUTE);
  });

  it('started: leaves the lock, asks for the Profile page and opens the Add a fact sheet', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-try'));
    await waitFor(() => expect(view.queryByTestId('feed-locked')).toBeNull());
    expect(view.getByTestId('tab-pages')).toBeTruthy();
    expect(consumePendingPage('feed')?.page).toBe('profile');
    expect(useAppSheet.getState().sheet).toEqual({ kind: 'fact' });
  });

  it('keeps Try busy under its own name until For You opens, with Profile asked for by then', async () => {
    setAccess('none', { eligible: true });
    const starts = jest.fn();
    server.use(
      http.post('*/api/auth/trial/start', () => {
        starts();
        return HttpResponse.json({ result: 'started', endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString() });
      }),
    );
    const view = await render(<FeedPages />);
    // The offer is spent before the start answers: hold the start there, on the reminder it sets up last.
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    const notifications = jest.requireMock('expo-notifications') as Record<string, unknown>;
    const cancel = notifications.cancelScheduledNotificationAsync;
    notifications.cancelScheduledNotificationAsync = () => held;
    // Put back however the test ends, or a failure here holds every later start too.
    try {
      await act(async () => { void fireEvent.press(view.getByTestId('feed-locked-try')); });
      await waitFor(() => expect(useSubscriptionStore.getState().trialOffer?.eligible).toBe(false));
      await act(async () => {});
      expect(view.queryByTestId('feed-locked-enable')).toBeNull();
      const button = view.getByTestId('feed-locked-try');
      expect(button).toHaveTextContent('Try Mera AI free for 30 days');
      expect(button.props.accessibilityState).toEqual({ busy: true, disabled: true });
      expect(usePendingPageStore.getState().request?.page).toBe('profile');
      await fireEvent.press(button);

      setScenario({ trial: 'used', tier: 'individual' as 'none' });
      await act(async () => answer());
      await waitFor(() => expect(view.getByTestId('tab-pages')).toBeTruthy());
      await waitFor(() => expect(useAppSheet.getState().sheet).toEqual({ kind: 'fact' }));
      expect(starts).toHaveBeenCalledTimes(1);
    } finally {
      notifications.cancelScheduledNotificationAsync = cancel;
      answer();
    }
  });

  it('a start that succeeds after the reader was told otherwise opens Profile all the same', async () => {
    setAccess('none', { eligible: true });
    server.use(
      http.post('*/api/auth/trial/start', () => {
        setScenario({ trial: 'running', tier: 'individual' });
        return HttpResponse.error();
      }),
    );
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-try'));
    await waitFor(() => expect(view.getByTestId('tab-pages')).toBeTruthy());
    await waitFor(() => expect(useAppSheet.getState().sheet).toEqual({ kind: 'fact' }));
    expect(usePendingPageStore.getState().request?.page).toBe('profile');
  });

  it('used: turns Try into Enable Mera AI, and never says why', async () => {
    setAccess('none', { eligible: true });
    // The offer read said eligible a moment ago; the start answers that another account used it.
    server.use(http.post('*/api/auth/trial/start', () => HttpResponse.json({ result: 'used' })));
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-try'));
    await waitFor(() => expect(view.getByText('Something went wrong')).toBeTruthy());
    expect(view.getByTestId('feed-locked-enable')).toBeTruthy();
    expect(view.queryByTestId('feed-locked-try')).toBeNull();
    expect(useAppSheet.getState().sheet).toBeNull();

    // Reopening the screen: no offer and nothing to explain.
    await view.unmount();
    const again = await render(<FeedPages />);
    expect(again.getByTestId('feed-locked-enable')).toBeTruthy();
    expect(again.queryByTestId('feed-locked-notice')).toBeNull();
    expect(again.queryByText(/already had/)).toBeNull();
  });

  describe('before the first answer', () => {
    const hidden = { includeHiddenElements: true };
    let reply: (eligible: boolean) => void;
    beforeEach(() => {
      setScenario({ trial: 'eligible', tier: 'none' });
      useSubscriptionStore.setState({ serverTier: 'none' });
      mockDeviceCheckToken.mockResolvedValue('token');
      const answer = new Promise<boolean>((resolve) => (reply = resolve));
      server.use(http.post('*/api/auth/trial/check', async () => HttpResponse.json({ eligible: await answer })));
    });
    afterEach(() => {
      mockDeviceCheckToken.mockReset().mockResolvedValue(null);
      useUserStore.setState({ userId: null });
    });

    it.each([
      ['Try, on a phone that can have a trial', true, 'feed-locked-try', 'feed-locked-enable'],
      ['Enable, on a phone that had one', false, 'feed-locked-enable', 'feed-locked-try'],
    ])('shows no button, then %s', async (_name, eligible, shown, never) => {
      useUserStore.setState({ userId: `locked-${eligible}` });
      const view = await render(<FeedPages />);
      await waitFor(() => expect(mockDeviceCheckToken).toHaveBeenCalled());
      expect(view.queryByTestId('feed-locked-try')).toBeNull();
      expect(view.queryByTestId('feed-locked-enable', hidden)).toBeNull();
      // Its place is kept, so nothing moves when Try appears.
      expect(view.getByTestId('feed-locked-try', hidden)).toBeTruthy();
      expect(view.getByTestId('feed-locked-use-free')).toBeTruthy();

      await act(async () => reply(eligible));
      await waitFor(() => expect(view.getByTestId(shown)).toBeTruthy());
      expect(view.queryByTestId(never, hidden)).toBeNull();
      expect(view.queryByTestId('feed-locked-notice')).toBeNull();
    });
  });

  it('failed: keeps Try and says so, aloud on iPhone too', async () => {
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    setScenario({ trial: 'eligible', tier: 'none' });
    server.use(http.post('*/api/auth/trial/start', () => HttpResponse.json({}, { status: 500 })));
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-try'));
    await waitFor(() => expect(view.getByText('Something went wrong. Try again.')).toBeTruthy());
    expect(view.getByTestId('feed-locked-try')).toBeTruthy();
    expect(spoken).toHaveBeenCalledWith('Something went wrong. Try again.');
    spoken.mockRestore();
    expect(consumePendingPage('feed')).toBeNull();
  });
});

describe('For You when the reader switched Mera AI off', () => {
  const ENDS = Date.now() + 30 * 86_400_000;
  let trigger: jest.SpyInstance;
  beforeEach(() => {
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('busy' as never);
  });
  afterEach(() => trigger.mockRestore());

  const freeDays = () => {
    setScenario({ trial: 'running', trialEndsAt: ENDS, tier: 'individual' });
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false, trialEndsAt: new Date(ENDS).toISOString() });
  };

  it.each([
    ['with free days running', freeDays],
    ['with free days not used', () => setAccess('none', { eligible: true })],
    ['with none left', () => setAccess('none', { eligible: false })],
  ])('shows the logo and the switch, and no button or link, %s', async (_name, seed) => {
    seed();
    useSubscriptionStore.setState({ aiOff: true });
    const view = await render(<FeedPages />);
    expect(view.getByTestId('feed-locked-logo')).toBeTruthy();
    expect(view.getByTestId('feed-locked-switch').props.accessibilityState).toMatchObject({ checked: false });
    await act(async () => new Promise((r) => setTimeout(r, 20))); // the phone check would have answered
    expect(view.queryAllByRole('button')).toEqual([]);
    expect(view.queryAllByRole('link')).toEqual([]);
    expect(view.queryByTestId('feed-locked-narration')).toBeNull();
    expect(view.queryByTestId('tab-pages')).toBeNull();
  });

  it.each([
    ['running free days', freeDays],
    ['unused free days', () => setAccess('none', { eligible: true })],
  ])('turning the switch on opens For You, with %s', async (_name, seed) => {
    seed();
    useSubscriptionStore.setState({ aiOff: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-switch'));
    await waitFor(() => expect(view.getByTestId('tab-pages')).toBeTruthy());
    expect(view.queryByTestId('feed-locked')).toBeNull();
    expect(useSubscriptionStore.getState().aiOff).toBe(false);
  });
});

describe('Free with On this phone', () => {
  const mode = (processingMode: ProcessingMode) => act(async () => useMeraProtocolStore.setState({ processingMode }));

  beforeEach(() => {
    resetFileSystem();
    installOnDeviceLlm();
    placeDownloadedModel(RELEVANCE_MODEL.modelId);
  });

  it('unlocks For You on the phone and locks it again on Private cloud', async () => {
    setAccess('none', { eligible: true });
    await hydrateMeraAi(); // as at launch: starts the watch
    const view = await render(<FeedPages />);
    expect(view.getByTestId('feed-locked')).toBeTruthy();
    await mode(ProcessingMode.OnDevice);
    await waitFor(() => expect(view.getByTestId('tab-pages')).toBeTruthy());
    expect(view.getByTestId('tab-pages')).toBeTruthy();
    expect(view.queryByTestId('feed-locked')).toBeNull();
    await mode(ProcessingMode.Cloud);
    expect(view.getByTestId('feed-locked')).toBeTruthy();
    expect(view.queryByTestId('tab-pages')).toBeNull();
  });
});

describe('the On this phone link at the foot of the locked screen', () => {
  it('is there on an iPhone 17, last, a 44 pt link that opens Mera Protocol in this tab', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    const link = await waitFor(() => view.getByTestId('feed-locked-on-phone'));
    expect(link.props.accessibilityRole).toBe('link');
    expect(link).toHaveTextContent('Run on this phone (Beta)');
    expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(link);
    // A screen of the For You tab's own stack, so Back returns here. No focus param: the link turns nothing on.
    expect(router.push).toHaveBeenCalledWith('/logged-in/app_container/feed/mera-protocol');
  });

  it('is not there on an iPhone 16', async () => {
    mockModelId = 'iPhone17,1';
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(view.queryByTestId('feed-locked-on-phone')).toBeNull();
  });
});

describe('the For You copy of Mera Protocol', () => {
  it('counts as the For You tab, so its new-content dot does not light while the reader is there', async () => {
    (useFocusEffect as jest.Mock).mockImplementation((run: () => void) => run());
    await render(<FeedMeraProtocolRoute />);
    expect(tabForSurface(useCurrentSurface.getState() as SurfaceId)).toBe('feed');
    (useFocusEffect as jest.Mock).mockReset();
  });
});

describe('the free version button on the locked screen', () => {
  it.each([
    ['the trial is on offer', true, 'feed-locked-try'],
    ['there is no trial', false, 'feed-locked-enable'],
  ])('sits under the main button and opens Explore when %s', async (_name, eligible, main) => {
    setAccess('none', { eligible });
    const view = await render(<FeedPages />);
    const buttons = view.getAllByRole('button').map((b) => b.props.testID);
    expect(buttons).toEqual([main, 'feed-locked-use-free']);
    const button = view.getByRole('button', { name: "No, I'll use the free version" });
    await fireEvent.press(button);
    expect(consumePendingPage('world')?.page).toBe('world');
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(String((router.navigate as jest.Mock).mock.calls[0][0])).toContain('world');
  });

  it('opens the first place of the stored order, never a publication', async () => {
    usePageOrderStore.setState({ stored: ['pub:a', 'country:NL', 'world'] });
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-use-free'));
    expect(consumePendingPage('world')?.page).toBe('country:NL');
    resetPageOrders();
  });

  it('waits while the trial starts, so the start cannot pull the reader back from Explore', async () => {
    setAccess('none', { eligible: true });
    let start: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (start = resolve));
    server.use(http.post('*/api/auth/trial/start', async () => {
      await held;
      return HttpResponse.json({}, { status: 500 });
    }));
    const view = await render(<FeedPages />);
    await act(async () => { void fireEvent.press(view.getByTestId('feed-locked-try')); });
    await fireEvent.press(view.getByTestId('feed-locked-use-free'));
    expect(router.navigate).not.toHaveBeenCalled();
    expect(consumePendingPage('world')).toBeNull();

    await act(async () => start());
    await waitFor(() => expect(view.getByText('Something went wrong. Try again.')).toBeTruthy());
    await fireEvent.press(view.getByTestId('feed-locked-use-free'));
    expect(consumePendingPage('world')?.page).toBe('world');
  });

  it('is never there for a paid plan or a running trial', async () => {
    setAccess('individual', null);
    const view = await render(<FeedPages />);
    expect(view.getByTestId('tab-pages')).toBeTruthy();
    expect(view.queryByTestId('feed-locked-use-free')).toBeNull();
  });
});

describe('fact routes while Mera AI is off', () => {
  const Probe = () => (
    <MeraAiRouteGate>
      <Text testID="fact-content">fact</Text>
    </MeraAiRouteGate>
  );

  it('redirect to For You', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<Probe />);
    expect(view.queryByTestId('fact-content')).toBeNull();
    await act(async () => {});
    expect(consumePendingPage('feed')?.page).toBe('feed');
  });

  it('show their content while Mera AI is on or unknown', async () => {
    setAccess('individual', null);
    const on = await render(<Probe />);
    expect(on.getByTestId('fact-content')).toBeTruthy();
    useSubscriptionStore.getState().reset();
    const unknown = await render(<Probe />);
    expect(unknown.getByTestId('fact-content')).toBeTruthy();
  });
});
