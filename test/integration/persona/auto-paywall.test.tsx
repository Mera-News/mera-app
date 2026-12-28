// When the daily reading runs out, Manage plan opens its paywall by itself, once per reset day
// (owner). Real stores, read hold and settings table; the router is the setup mock.
import { act, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import React from 'react';
import { router } from 'expo-router';
import AutoPaywallHost, { AUTO_PAYWALL_KEY } from '@/components/custom/for-you/AutoPaywallHost';
import { deleteSetting, getSetting } from '@/lib/database/services/setting-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { setCurrentPathname } from '@/lib/nav-state';
import { useOpenUpdateNotes } from '@/lib/ota-notice';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';

jest.setTimeout(30_000);

const PLANS = '/logged-in/preferences/manage-subscription?plans=1';
const push = router.push as jest.Mock;
const appStateListeners: ((s: string) => void)[] = [];
jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, l) => {
    appStateListeners.push(l as (s: string) => void);
    return { remove: () => appStateListeners.splice(appStateListeners.indexOf(l as (s: string) => void), 1) } as never;
});
const tomorrow = () => Date.now() + 2 * 3_600_000;

beforeEach(async () => {
    push.mockClear();
    await deleteSetting(AUTO_PAYWALL_KEY);
    useSubscriptionStore.getState().reset();
    useSubscriptionStore.setState({ serverTier: 'starter' });
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
    setCurrentPathname('/logged-in/app_container');
});

afterEach(() => resetReadHold());

it('opens the plans once when the hold starts', async () => {
    await setReadHold({ resetAt: tomorrow() });
    await render(<AutoPaywallHost />);
    await waitFor(() => expect(push).toHaveBeenCalledWith(PLANS));
    expect(await getSetting(AUTO_PAYWALL_KEY)).not.toBeNull();
});

it('waits while What\'s new is open', async () => {
    useOpenUpdateNotes.setState({ open: true, notes: null });
    await setReadHold({ resetAt: tomorrow() });
    await render(<AutoPaywallHost />);
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(push).not.toHaveBeenCalled();
    await act(async () => useOpenUpdateNotes.setState({ open: false }));
    await act(async () => {
        appStateListeners.forEach((l) => l('active'));
        await new Promise((r) => setTimeout(r, 200));
    });
    expect(push).toHaveBeenCalledWith(PLANS);
});

it('does not open again for the same reset day', async () => {
    await setReadHold({ resetAt: tomorrow() });
    await render(<AutoPaywallHost />);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    await act(async () => {
        appStateListeners.forEach((l) => l('active'));
        await new Promise((r) => setTimeout(r, 200));
    });
    expect(push).toHaveBeenCalledTimes(1);
});

it('opens again on a new reset day', async () => {
    await setReadHold({ resetAt: tomorrow() });
    await render(<AutoPaywallHost />);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    await act(() => setReadHold({ resetAt: Date.now() + 26 * 3_600_000 }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
});

it('never opens on Professional, on this phone, or over onboarding', async () => {
    await setReadHold({ resetAt: tomorrow() });
    useSubscriptionStore.setState({ serverTier: 'professional' });
    const a = await render(<AutoPaywallHost />);
    useSubscriptionStore.setState({ serverTier: 'starter' });
    await a.unmount();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
    const b = await render(<AutoPaywallHost />);
    await b.unmount();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
    setCurrentPathname('/logged-in/onboarding');
    await render(<AutoPaywallHost />);
    await new Promise((r) => setTimeout(r, 200));
    expect(push).not.toHaveBeenCalled();
    expect(await getSetting(AUTO_PAYWALL_KEY)).toBeNull();
});

it('never opens for a plan paid in another store: there is nothing to buy here', async () => {
    const id = 'mera-news-individual-plan';
    const paidIn = (store: string) => useSubscriptionStore.setState({ serverTier: 'individual', customerInfo: { entitlements: { active: { [id]: { identifier: id, store } } } } as never });
    await setReadHold({ resetAt: tomorrow() });
    paidIn('PLAY_STORE');
    const other = await render(<AutoPaywallHost />);
    await new Promise((r) => setTimeout(r, 500));
    expect(push).not.toHaveBeenCalled();
    await other.unmount();
    paidIn('APP_STORE');
    await render(<AutoPaywallHost />);
    await waitFor(() => expect(push).toHaveBeenCalledWith(PLANS));
});

it('never opens while Mera AI is off (the locked screen owns it)', async () => {
    await setReadHold({ resetAt: tomorrow() });
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false, trialEndsAt: new Date(Date.now() - 1000).toISOString() });
    await render(<AutoPaywallHost />);
    await new Promise((r) => setTimeout(r, 200));
    expect(push).not.toHaveBeenCalled();
});

it('never opens over Welcome back (the reader is choosing restore or the wizard)', async () => {
    await setReadHold({ resetAt: tomorrow() });
    setCurrentPathname('/logged-in/welcome-back');
    await render(<AutoPaywallHost />);
    await new Promise((r) => setTimeout(r, 200));
    expect(push).not.toHaveBeenCalled();
    expect(await getSetting(AUTO_PAYWALL_KEY)).toBeNull();
});
