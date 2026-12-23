// The For You tab on Free: the locked screen, its loading state, the Try / Enable buttons and the fact
// routes. Real stores, real trial client over the mock backend; faked: the pager (TabPages, heavy),
// its two pages, and the router.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import React from 'react';
import { StyleSheet, Text } from 'react-native';

import FeedMeraProtocolRoute from '@/app/logged-in/app_container/feed/mera-protocol';
import { useCurrentSurface } from '@/components/custom/nav/current-surface';
import { tabForSurface, type SurfaceId } from '@/components/custom/nav/page-registry';
import FeedPages from '@/components/custom/feed/FeedPages';
import MeraAiRouteGate from '@/components/custom/for-you/locked/MeraAiRouteGate';
import { consumePendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { clearAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { ProcessingMode } from '@/lib/generated/graphql-types';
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
  it('shows the lock and no For You header', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    expect(view.getByTestId('feed-locked')).toBeTruthy();
    expect(view.queryByTestId('tab-pages')).toBeNull();
    expect(view.queryByTestId('feed-pages')).toBeNull();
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

  it('offers Try with the no-payment line while the trial is on offer', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    expect(view.getByText('Try Mera AI free for 30 days')).toBeTruthy();
    expect(view.getByText('No payment details required.')).toBeTruthy();
    expect(view.getByText(/On Free you can/)).toBeTruthy();
    expect(view.getByText("If you've set up a profile, it's still on your phone.")).toBeTruthy();
    expect(view.queryByTestId('feed-locked-enable')).toBeNull();
  });

  it('offers Enable Mera AI once the trial is used, and it opens the paywall', async () => {
    setAccess('none', { eligible: false });
    const view = await render(<FeedPages />);
    expect(view.queryByTestId('feed-locked-try')).toBeNull();
    expect(view.queryByText('No payment details required.')).toBeNull();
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
      expect(view.getByTestId('feed-locked-free-can')).toBeTruthy();

      await act(async () => reply(eligible));
      await waitFor(() => expect(view.getByTestId(shown)).toBeTruthy());
      expect(view.queryByTestId(never, hidden)).toBeNull();
      expect(view.queryByTestId('feed-locked-notice')).toBeNull();
    });
  });

  it('failed: keeps Try and says so', async () => {
    setScenario({ trial: 'eligible', tier: 'none' });
    server.use(http.post('*/api/auth/trial/start', () => HttpResponse.json({}, { status: 500 })));
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-try'));
    await waitFor(() => expect(view.getByText('Something went wrong. Try again.')).toBeTruthy());
    expect(view.getByTestId('feed-locked-try')).toBeTruthy();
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

describe('free-plan links on the locked screen', () => {
  it('draws the four phrases as links inside the free-plan line', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    for (const tag of ['stories', 'explore', 'search', 'saved']) {
      const link = view.getByTestId(`feed-locked-link-${tag}`);
      expect(link.props.accessibilityRole).toBe('link');
    }
    expect(view.getByTestId('feed-locked-link-stories')).toHaveTextContent('follow stories');
    expect(view.getByTestId('feed-locked-link-saved')).toHaveTextContent('save articles');
  });

  it.each([
    ['stories', 'stories', 'stories'],
    ['explore', 'world', 'world'],
    ['saved', 'library', 'saved'],
  ])('%s opens the %s tab on its page', async (tag, tab, page) => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId(`feed-locked-link-${tag}`));
    expect(consumePendingPage(tab as 'stories')?.page).toBe(page);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(String((router.navigate as jest.Mock).mock.calls[0][0])).toContain(tab);
  });

  it('search opens the Search screen', async () => {
    setAccess('none', { eligible: true });
    const view = await render(<FeedPages />);
    await fireEvent.press(view.getByTestId('feed-locked-link-search'));
    expect(router.push).toHaveBeenCalledWith('/logged-in/search');
  });
});

describe('the free version button on the locked screen', () => {
  it.each([
    ['the trial is on offer', true, 'feed-locked-try'],
    ['there is no trial', false, 'feed-locked-enable'],
  ])('sits under the main button and opens Stories when %s', async (_name, eligible, main) => {
    setAccess('none', { eligible });
    const view = await render(<FeedPages />);
    const buttons = view.getAllByRole('button').map((b) => b.props.testID);
    expect(buttons).toEqual([main, 'feed-locked-use-free']);
    const button = view.getByRole('button', { name: "No, I'll use the free version" });
    await fireEvent.press(button);
    expect(consumePendingPage('stories')?.page).toBe('stories');
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(String((router.navigate as jest.Mock).mock.calls[0][0])).toContain('stories');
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
