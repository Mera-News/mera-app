// Live chat (a person, through Intercom) is for every reader until the RevenueCat offering says
// `live_chat_free: false`; then Free reaches the team by email from the same Support button (owner). Real subscription and user stores; the Intercom SDK
// and the mail app are the faked edges. `initialize` being called is "the chat was attempted".
import Intercom from '@intercom/intercom-react-native';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Linking, Pressable } from 'react-native';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import { useToast } from '@/components/ui/toast';
import { presentIntercomMessenger, useSupportAction } from '@/lib/intercom';
import * as revenuecat from '@/lib/revenuecat';
import { freeHasLiveChat, refreshFreeLiveChat } from '@/lib/subscription/live-chat';
import { syncEntitlement } from '@/lib/subscription/entitlement-sync';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('@intercom/intercom-react-native', () => ({
    __esModule: true,
    default: { initialize: jest.fn(() => Promise.reject(new Error('no SDK'))), logout: jest.fn() },
}));
jest.mock('@/lib/config/endpoints', () => ({
    ...jest.requireActual('@/lib/config/endpoints'),
    INTERCOM_APP_ID: 'app',
    INTERCOM_IOS_KEY: 'ios_sdk-key',
    INTERCOM_ANDROID_KEY: 'android_sdk-key',
}));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
    initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

const attempted = jest.mocked(Intercom.initialize);
let openURL: jest.SpyInstance;

const FREE = { serverTier: 'none' };
const PLANS = {
    paid: { serverTier: 'professional', serverPaid: true },
    trial: { serverTier: 'individual', serverPaid: false, trialEndsAt: new Date(Date.now() + 86_400_000).toISOString() },
    unknown: {},
} as const;
const plan = (state: object) => useSubscriptionStore.setState(state as never);

/** What the offering's metadata answers; null is no offering (no network, SDK not set up). */
const offering = async (metadata: Record<string, unknown> | null) => {
    jest.spyOn(revenuecat, 'getOfferingSafe').mockResolvedValue(metadata && ({ metadata } as never));
    await act(async () => { await refreshFreeLiveChat(); });
};
const OFF = { live_chat_free: false };

beforeAll(initI18nEn, 60_000);
beforeEach(async () => {
    jest.restoreAllMocks();
    await offering(OFF);
    useSubscriptionStore.getState().reset();
    useUserStore.setState({ userPersona: null });
    useNetworkStore.setState({ isConnected: true });
    attempted.mockClear();
    openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
});

const tap = async () => {
    const hook = await renderHook(() => useSupportAction());
    await act(async () => { await hook.result.current.openSupport(); });
};

it.each([
    ['no key', {}],
    ['the text "false"', { live_chat_free: 'false' }],
    ['true', { live_chat_free: true }],
])('Free keeps live chat with %s', async (_name, metadata) => {
    await offering(metadata);
    plan(FREE);
    await tap();
    expect(attempted).toHaveBeenCalled();
});

it('no offering keeps the last answer', async () => {
    await offering(null);
    expect(freeHasLiveChat()).toBe(false);
});

it('the entitlement sync reads the switch', async () => {
    await offering({});
    jest.spyOn(revenuecat, 'getOfferingSafe').mockResolvedValue({ metadata: OFF } as never);
    void syncEntitlement({ force: true }).catch(() => undefined);
    await waitFor(() => expect(freeHasLiveChat()).toBe(false));
});

it('switched off, Free goes straight to email', async () => {
    plan(FREE);
    await tap();
    expect(attempted).not.toHaveBeenCalled();
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^mailto:/));
    await expect(presentIntercomMessenger()).resolves.toBe(false);
    expect(attempted).not.toHaveBeenCalled();
});

it.each(Object.entries(PLANS))('%s is offered live chat', async (_name, state) => {
    plan(state);
    await tap();
    expect(attempted).toHaveBeenCalled();
});

it('a blocked reader keeps live chat on Free', async () => {
    plan(FREE);
    useUserStore.setState({ userPersona: { blockedByLlm: true } as never });
    await tap();
    expect(attempted).toHaveBeenCalled();
});

it('a plan that ends and starts again switches at once', async () => {
    const hook = await renderHook(() => useSupportAction());
    const open = () => act(async () => { await hook.result.current.openSupport(); });
    plan(PLANS.paid);
    await open();
    expect(attempted).toHaveBeenCalledTimes(1);
    plan({ serverTier: 'none', serverPaid: false });
    await open();
    expect(attempted).toHaveBeenCalledTimes(1);
    plan(PLANS.paid);
    await open();
    expect(attempted).toHaveBeenCalledTimes(2);
});

function Card() {
    const toast = useToast();
    toastManager.setToastInstance(toast);
    const menu = useArticleMenu({ subject: { origin: 'article', surface: 'detail', articleId: 'a1', title: 'T' } as never });
    return (
        <>
            <Pressable testID="open-menu" onPress={() => menu.open()} />
            {menu.element}
        </>
    );
}
const press = async (id: string) => {
    await waitFor(() => expect(screen.getByTestId(id)).toBeTruthy());
    await act(async () => { fireEvent.press(screen.getByTestId(id)); });
};

it('the article menu offers the Live chat row and names it only on a plan that has it', async () => {
    plan(FREE);
    await render(<Card />);
    await press('open-menu');
    expect(screen.queryByText(/live chat/i)).toBeNull();
    await press('menu-support');
    expect(screen.queryByTestId('menu-live-chat')).toBeNull();
    expect(screen.getByTestId('menu-faq')).toBeTruthy();

    await act(async () => { plan(PLANS.paid); });
    expect(screen.getByTestId('menu-live-chat')).toBeTruthy();
});

it('a paid reader reads live chat in the Support line', async () => {
    plan(PLANS.paid);
    await render(<Card />);
    await press('open-menu');
    expect(screen.getByText('Report a bug, live chat, FAQ, tutorial')).toBeTruthy();
});
