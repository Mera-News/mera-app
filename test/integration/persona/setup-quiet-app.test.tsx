// While setup is on, the app around the question is quiet: other tabs off, nothing pops up, no restart,
// Android Back is setup's. Each is back once setup ends. The real hosts; native edges are faked.
import React from 'react';
import { BackHandler, I18nManager } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { router, usePathname, useSegments } from 'expo-router';

import AppLayout from '@/app/logged-in/app_container/_layout';
import YouLayout from '@/app/logged-in/app_container/you/_layout';
import FeedbackRequestAutoShowHost from '@/components/custom/feedback-request/FeedbackRequestAutoShowHost';
import AutoPaywallHost from '@/components/custom/for-you/AutoPaywallHost';
import { hydrateMeraButtonCorner } from '@/components/custom/mera-button/corner';
import MeraButtonHost from '@/components/custom/mera-button/MeraButtonHost';
import { setTabDot } from '@/components/custom/nav/current-surface';
import { useOpeningTabBack } from '@/components/custom/nav/use-opening-tab-back';
import ModelDownloadBanner from '@/components/custom/ModelDownloadBanner';
import NotificationSheetHost from '@/components/custom/notifications/NotificationSheetHost';
import TranslationUnavailablePrompt from '@/components/custom/TranslationUnavailablePrompt';
import SetupHost from '@/components/custom/setup/SetupHost';
import { activeHolds } from '@/lib/app-restart';
import { deleteSetting } from '@/lib/database/services/setting-service';
import { setCurrentPathname } from '@/lib/nav-state';
import { LIST_END_RESERVE, reportTabBarTop, useListEndClearance } from '@/lib/navigation/tab-bar';
import { noticePendingUpdate, useOpenUpdateNotes } from '@/lib/ota-notice';
import { beginSetup, endSetup, reportSetupBand, reportSetupCardHeight, setSetupStep } from '@/lib/setup/setup-store';
import { __resetSplashHoldForTests, isStartScreen, SplashReleaser } from '@/lib/splash-hold';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';
import { MaterialIcons } from '@expo/vector-icons';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

const mockTriggers = new Map<string, Record<string, unknown> & { children?: React.ReactNode }>();
const mockBar: { minimizeBehavior?: string; unstable_nativeProps?: unknown } = {};
jest.mock('expo-router/native-tabs', () => {
    const Trigger = (props: { name: string }) => {
        mockTriggers.set(props.name, props);
        return null;
    };
    Trigger.Badge = function Badge() {
        return null;
    };
    Trigger.Icon = function Icon() {
        return null;
    };
    Trigger.Label = function Label() {
        return null;
    };
    Trigger.VectorIcon = function VectorIcon() {
        return null;
    };
    const NativeTabs = ({ children, minimizeBehavior, unstable_nativeProps }: { children: React.ReactNode; minimizeBehavior: string; unstable_nativeProps?: unknown }) => {
        mockBar.minimizeBehavior = minimizeBehavior;
        mockBar.unstable_nativeProps = unstable_nativeProps;
        return children;
    };
    NativeTabs.Trigger = Trigger;
    return { NativeTabs };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('@/components/custom/cards/use-starred-publications-sync', () => ({ useStarredPublicationsSync: () => {} }));
jest.mock('@/components/custom/tracked-stories/use-stories-dot', () => ({ useStoriesDot: () => false }));
jest.mock('@/lib/onboarding-data/background', () => ({ startOnboardingBackgroundWork: jest.fn() }));
jest.mock('@/components/custom/onboarding/mark/LoadingMark', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({ useAppHotTopics: () => ({ rows: [], loading: false }) }));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
}));
jest.mock('@/lib/mera-protocol-toolkit/core/downloadService', () => ({
    ...jest.requireActual('@/lib/mera-protocol-toolkit/core/downloadService'),
    useDownloadBytes: () => ({ doneBytes: 1, totalBytes: 2 }),
}));
jest.mock('@/lib/auth-client', () => {
    const actual = jest.requireActual('@/lib/auth-client');
    return { ...actual, authClient: { ...actual.authClient, useSession: () => ({ data: { user: { id: 'user-1' } }, isPending: false }) } };
});
jest.mock('@/lib/feedback-requests/feedback-request-state', () => ({
    ...jest.requireActual('@/lib/feedback-requests/feedback-request-state'),
    readFeedbackRequestsState: async () => ({}),
    pickAutoShowCandidate: () => 'request-1',
    markFeedbackRequestShown: async () => true,
}));
jest.mock('@/lib/stores/pending-notification-route', () => ({
    ...jest.requireActual('@/lib/stores/pending-notification-route'),
    isStartupGatePassed: () => true,
    isFeedbackRequestRoutePending: async () => false,
}));
jest.mock('@/components/custom/feedback-request/feedback-request-consent', () => ({ consentBlocksFeedbackRequest: async () => false }));
jest.mock('@/lib/translation-service', () => ({
    ...jest.requireActual('@/lib/translation-service'),
    useTranslationBlocked: () => ({ permanent: true, deviceUnsupported: false }),
    isTranslationVerified: () => true,
}));
const mockShow = jest.fn();
jest.mock('@/components/ui/toast', () => ({
    ...jest.requireActual('@/components/ui/toast'),
    useToast: () => ({ show: mockShow, close: jest.fn(), isActive: () => false }),
}));

const screenOptions = new Map<string, { gestureEnabled?: boolean }>();
const expoRouter = require('expo-router');
expoRouter.Stack = Object.assign(({ children }: { children: React.ReactNode }) => children, {
    Screen: ({ name, options }: { name: string; options?: { gestureEnabled?: boolean } }) => {
        screenOptions.set(name, options ?? {});
        return null;
    },
});

const backs: Parameters<typeof BackHandler.addEventListener>[1][] = [];
jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
    backs.push(listener);
    return { remove: () => void backs.splice(backs.indexOf(listener), 1) };
});

const at = (tab: string) => jest.mocked(useSegments).mockReturnValue(['logged-in', 'app_container', tab] as never);
const begin = () => act(async () => beginSetup('user-1'));
const end = () => act(async () => endSetup());
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const badge = (tab: string) =>
    React.Children.toArray(mockTriggers.get(tab)?.children).find(
        (c) => React.isValidElement(c) && (c.type as { name?: string }).name === 'Badge',
    ) as React.ReactElement<{ hidden: boolean }>;

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    mockTriggers.clear();
    backs.length = 0;
    mockShow.mockClear();
    jest.mocked(router.push).mockClear();
    jest.mocked(router.navigate).mockClear();
    useSubscriptionStore.getState().reset();
    useSubscriptionStore.setState({ serverTier: 'starter' });
    setCurrentPathname('/logged-in/app_container/world');
    jest.mocked(usePathname).mockReturnValue('/logged-in/app_container/world');
    at('world');
});
afterEach(async () => {
    await end();
    await cleanup();
    resetReadHold();
    await settleWrites();
});

it('other tabs are off, no badge, the bar stays put; all back after', async () => {
    await begin();
    setTabDot('stories', true);
    await render(<AppLayout />);
    for (const name of ['feed', 'stories', 'world', 'library', 'you']) {
        expect(mockTriggers.get(name)).toMatchObject({ disabled: name !== 'world', disablePopToTop: true });
    }
    expect(badge('stories').props.hidden).toBe(true);
    expect(mockBar.minimizeBehavior).toBe('never');
    await end();
    expect(mockTriggers.get('stories')).toMatchObject({ disabled: false, disablePopToTop: undefined });
    expect(badge('stories').props.hidden).toBe(false);
    expect(mockBar.minimizeBehavior).toBe('onScrollDown');
    setTabDot('stories', false);
});

// iOS 26 paints every unpicked SF Symbol in the label colour, whatever iconColor says. Under setup's dim
// that reads as drawn; with no dim a closed tab needs its grey baked in.
it('a closed tab is a symbol under the dim, and a grey image once a question shows none', async () => {
    const image = jest.spyOn(MaterialIcons, 'getImageSource').mockImplementation((async (name: string) => ({ uri: name })) as never);
    const icon = (tab: string) =>
        (
            React.Children.toArray(mockTriggers.get(tab)?.children).find(
                (c) => React.isValidElement(c) && (c.type as { name?: string }).name === 'Icon',
            ) as React.ReactElement<{ sf?: unknown; renderingMode?: string; src?: unknown }>
        ).props;
    await begin();
    await act(async () => setSetupStep('live'));
    await render(<AppLayout />);
    await act(async () => reportSetupBand({ top: 60, height: 60 }));
    await wait(1100);
    expect(icon('feed').sf).toBeDefined();

    // Something added: the dim goes, and the closed tab goes grey at once.
    await act(async () => reportSetupBand(null));
    expect(icon('world').sf).toBeDefined();
    expect(icon('feed')).toMatchObject({ src: { uri: 'newspaper' }, renderingMode: 'original' });
    expect(icon('feed').sf).toBeUndefined();
    expect(image).toHaveBeenCalledWith('newspaper', 24, '#747474');

    // The next question has no dim yet: no swap while its screen opens, a swap if none comes.
    await act(async () => setSetupStep('trust'));
    expect(icon('feed').sf).toBeDefined();
    await wait(1100);
    expect(icon('feed').sf).toBeUndefined();

    await end();
    expect(icon('feed').sf).toBeDefined();
    image.mockRestore();
});

// UIKit follows the phone's language, not the app's: setup's arrow is placed by the app's layout.
it('the native bar runs the way the app’s layout does', async () => {
    const rtl = jest.replaceProperty(I18nManager, 'isRTL', true);
    await render(<AppLayout />);
    expect(mockBar.unstable_nativeProps).toEqual({ direction: 'rtl' });
    rtl.restore();
});

it('the pushed Notifications screen has no swipe of its own', async () => {
    await begin();
    await render(<YouLayout />);
    expect(screenOptions.get('notifications')).toMatchObject({ gestureEnabled: false });
    await end();
    expect(screenOptions.get('notifications')).toMatchObject({ gestureEnabled: true });
});

it('Android Back is not the opening tab’s in setup, and setup’s tabs are not remembered as it', async () => {
    await begin();
    const hook = await renderHook(() => useOpeningTabBack());
    at('stories');
    await hook.rerender({});
    const back = () => backs.at(-1)?.({} as never);
    expect(back()).toBe(false);
    // Setup ends on For you: that is the tab Back returns to, not Explore.
    at('feed');
    await hook.rerender({});
    await end();
    await hook.rerender({});
    at('library');
    await hook.rerender({});
    expect(back()).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith('/logged-in/app_container/feed');
});

it('no Mera button', async () => {
    await hydrateMeraButtonCorner();
    reportTabBarTop(83, 1334);
    await begin();
    await render(<MeraButtonHost />, { wrapper: GestureHandlerRootView });
    expect(screen.toJSON()).not.toBeNull();
    expect(JSON.stringify(screen.toJSON())).not.toContain('"onLayout"');
    await end();
    let overlay = screen.root!;
    while (overlay && !overlay.props.onLayout) overlay = overlay.children[0] as typeof overlay;
    expect(overlay).toBeTruthy();
});

it('no paywall by itself', async () => {
    await deleteSetting('auto_paywall_shown_for');
    await setReadHold({ resetAt: Date.now() + 2 * 3_600_000 });
    await begin();
    await render(<AutoPaywallHost />);
    await wait(200);
    expect(router.push).not.toHaveBeenCalled();
});

it('no feedback request by itself until setup ends', async () => {
    await begin();
    await render(<FeedbackRequestAutoShowHost />);
    await wait(1800);
    expect(router.push).not.toHaveBeenCalled();
    await end();
    await waitFor(() => expect(router.push).toHaveBeenCalled(), { timeout: 5000 });
});

it('no What’s new, translation notice or model banner until setup ends', async () => {
    useOpenUpdateNotes.setState({ open: true, notes: [] });
    await begin();
    await render(
        <GestureHandlerRootView>
            <NotificationSheetHost />
            <TranslationUnavailablePrompt />
            <ModelDownloadBanner />
        </GestureHandlerRootView>,
    );
    expect(screen.queryByText('notificationCenter.update.notesTitle')).toBeNull();
    expect(screen.queryByTestId('update-notes-done')).toBeNull();
    expect(mockShow).not.toHaveBeenCalled();
    expect(screen.queryByText(/%/)).toBeNull();
    await end();
    expect(await screen.findByTestId('update-notes-done')).toBeTruthy();
    expect(mockShow).toHaveBeenCalled();
    expect(screen.getByText(/%/)).toBeTruthy();
    useOpenUpdateNotes.setState({ open: false });
});

it('an update goes to the inbox without a toast', async () => {
    const toast = jest.spyOn(toastManager, 'showNotifiedToast').mockResolvedValue(undefined as never);
    await begin();
    await act(async () => noticePendingUpdate('update-in-setup'));
    expect(toast).not.toHaveBeenCalled();
    await end();
    await act(async () => noticePendingUpdate('update-after-setup'));
    expect(toast).toHaveBeenCalled();
    toast.mockRestore();
});

it('the launch look stays until the first question, not until the route changes', async () => {
    __resetSplashHoldForTests();
    await begin();
    await render(<SplashReleaser />);
    await wait(400);
    expect(isStartScreen()).toBe(true);
});

it('restarts are held by the host, and free after', async () => {
    await begin();
    await render(<SetupHost />, { wrapper: GestureHandlerRootView });
    await waitFor(() => expect(activeHolds('language')).toContain('setup'));
    await end();
    await waitFor(() => expect(activeHolds('language')).not.toContain('setup'));
});

it("a list leaves room for the card, not for the Mera button too, while setup is on", async () => {
    const hook = await renderHook(() => useListEndClearance());
    const free = hook.result.current;
    await begin();
    await act(async () => reportSetupCardHeight(200));
    expect(hook.result.current).toBe(free - LIST_END_RESERVE + 224);
    await end();
    expect(hook.result.current).toBe(free);
});
