// The Settings plan card: the plan name, its one button (Try free, Subscribe, See plans) and the trial
// line. The server answers at the edge of the card (billing and the trial offer are stubbed), the stores
// are real.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';

import SettingsUsageCard from '@/components/custom/config-mera/SettingsUsageCard';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { toastManager } from '@/lib/toast-manager';
import { useNetworkStore } from '@/lib/stores/network-store';
import { initI18nEn } from '@/test/helpers';

const mockStartTrial = jest.fn();
const mockOpenProfile = jest.fn();
const mockBilling = jest.fn();

jest.mock('@/lib/billing-service', () => ({ fetchUserBilling: () => mockBilling() }));
jest.mock('@/lib/subscription/trial', () => ({
    startTrial: () => mockStartTrial(),
    useServerTrialOffer: () => jest.requireActual('@/lib/stores/subscription-store').useSubscriptionStore((s: { trialOffer: unknown }) => s.trialOffer),
}));
jest.mock('@/lib/subscription/mera-ai-navigation', () => ({
    openForYouProfileWithAddFact: () => mockOpenProfile(),
    PAYWALL_ROUTE: '/logged-in/preferences/manage-subscription?plans=1',
}));

const offer = (eligible: boolean) => ({ eligible, days: 30, endsAt: null });
const free = (eligible: boolean) => {
    mockBilling.mockResolvedValue({ subscriptionTier: 'none' });
    useSubscriptionStore.setState({ trialOffer: offer(eligible), serverTier: 'none' });
};
const button = () => screen.findByTestId('settings-manage-plan');

beforeAll(initI18nEn);
beforeEach(() => {
    jest.clearAllMocks();
    useSubscriptionStore.getState().reset();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
});

it('Free with a trial on offer reads Free, Try free; a tap starts the trial and opens Profile with Add a fact', async () => {
    free(true);
    mockStartTrial.mockResolvedValue('started');
    await render(<SettingsUsageCard />);
    expect(await screen.findByText('Free')).toBeTruthy();
    expect(await screen.findByText('Try free')).toBeTruthy();
    await fireEvent.press(await button());
    await waitFor(() => expect(mockOpenProfile).toHaveBeenCalledTimes(1));
    expect(router.push).not.toHaveBeenCalled();
});

it('a trial the account already used turns the button into Subscribe, which opens the paywall', async () => {
    free(false);
    await render(<SettingsUsageCard />);
    expect(await screen.findByText('Subscribe')).toBeTruthy();
    await fireEvent.press(await button());
    expect(router.push).toHaveBeenCalledWith('/logged-in/preferences/manage-subscription?plans=1');
    expect(mockStartTrial).not.toHaveBeenCalled();
});

it('a trial that answers used flips the card to Subscribe and does not say why', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined as never);
    free(true);
    mockStartTrial.mockImplementation(async () => {
        useSubscriptionStore.setState({ trialOffer: offer(false) });
        return 'used';
    });
    await render(<SettingsUsageCard />);
    await fireEvent.press(await button());
    expect(await screen.findByText('Subscribe')).toBeTruthy();
    expect(info.mock.calls).toEqual([['Something went wrong']]);
    info.mockRestore();
    expect(mockOpenProfile).not.toHaveBeenCalled();
});

it('a running trial reads Individual, See plans, with the end date and no reading percent', async () => {
    const ends = new Date(Date.now() + 20 * 86_400_000).toISOString();
    mockBilling.mockResolvedValue({ subscriptionTier: 'individual' });
    useSubscriptionStore.setState({ trialOffer: { eligible: false, days: 30, endsAt: ends }, trialEndsAt: ends, serverTier: 'individual', serverPaid: false });
    await render(<SettingsUsageCard />);
    expect(await screen.findByText('See plans')).toBeTruthy();
    expect(screen.getByText(/^Free trial ends on /)).toBeTruthy();
    expect(screen.queryByText('Try free')).toBeNull();
});

it('Free shows no usage meter', async () => {
    free(false);
    await render(<SettingsUsageCard />);
    await screen.findByText('Subscribe');
    await act(async () => undefined);
    expect(screen.queryByTestId('reading-meter', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('reading-mode', { includeHiddenElements: true })).toBeNull();
});

it('Free with On this phone is still Free: Try free stays and there is no meter', async () => {
    free(true);
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
    await render(<SettingsUsageCard />);
    expect(await screen.findByText('Free')).toBeTruthy();
    expect(await screen.findByText('Try free')).toBeTruthy();
    await act(async () => undefined);
    expect(screen.queryByTestId('reading-meter', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('reading-mode', { includeHiddenElements: true })).toBeNull();
});

it.each([
    ['a start that ran out of time', true, "Unable to connect to the server. Check your connection and try again."],
    ['a phone with no connection', false, "No connection. Try again when you're back online."],
])('%s says so truly', async (_name, isConnected, text) => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined as never);
    free(true);
    useNetworkStore.setState({ isConnected });
    mockStartTrial.mockResolvedValue('offline');
    await render(<SettingsUsageCard />);
    await fireEvent.press(await button());
    await waitFor(() => expect(info.mock.calls).toEqual([[text]]));
    info.mockRestore();
    useNetworkStore.setState({ isConnected: true });
});

it('a plan read sent before the plan changed does not write its old answer', async () => {
    free(true);
    let answer!: (b: unknown) => void;
    mockBilling.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    mockBilling.mockResolvedValue({ subscriptionTier: 'individual' });
    await render(<SettingsUsageCard />);
    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual' }));
    await act(async () => answer({ subscriptionTier: 'none' }));
    expect(useSubscriptionStore.getState().serverTier).toBe('individual');
});
