// Manage plan on a trial: the trial is checked before the granted branch, and Free shows no usage.
import { render, screen } from '@testing-library/react-native';
import React from 'react';

import ManageSubscriptionScreen from '@/components/custom/config-mera/ManageSubscriptionScreen';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';

const mockHook = jest.fn();
jest.mock('@/components/custom/config-mera/useManageSubscription', () => ({ useManageSubscription: () => mockHook() }));
jest.mock('@/components/custom/config-mera/useRestorePurchases', () => ({ useRestorePurchases: () => ({ restoring: false, restore: jest.fn() }) }));
jest.mock('@/lib/hooks/use-feed-counts', () => ({ useFeedCounts: () => ({ articleCount: 0, analysedCount: 0, relevantCount: 0 }) }));
jest.mock('@/lib/intercom', () => ({ useSupportAction: () => ({ openSupport: jest.fn() }) }));
jest.mock('@/components/custom/config-mera/ReadingMeter', () => ({ __esModule: true, default: () => null, useReadingFetch: () => ({ used: null, online: true }) }));

const view = (planDisplay: { tier: string | null; pending: boolean; known: boolean }) => ({
    loading: false,
    purchaseStatus: 'idle',
    checkAgain: jest.fn(),
    isPremium: false,
    activeEntitlement: null,
    handleViewPlans: jest.fn(),
    handleCustomerCenter: jest.fn(),
    planDisplay,
    effectiveTier: planDisplay.tier ?? undefined,
    isPaid: planDisplay.tier != null,
});

beforeAll(initI18nEn);
beforeEach(() => useSubscriptionStore.getState().reset());

it('a running trial names Individual and the end date, not the granted Free line', async () => {
    const ends = new Date(Date.now() + 10 * 86_400_000).toISOString();
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false, trialEndsAt: ends });
    mockHook.mockReturnValue(view({ tier: 'individual', pending: false, known: true }));
    await render(<ManageSubscriptionScreen />);
    expect(screen.getByText('Mera News Individual')).toBeTruthy();
    expect(screen.getByText(/^Free trial ends on /)).toBeTruthy();
});

it('Free shows no usage card', async () => {
    useSubscriptionStore.setState({ serverTier: 'none' });
    mockHook.mockReturnValue(view({ tier: null, pending: false, known: true }));
    await render(<ManageSubscriptionScreen />);
    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.queryByTestId('manage-usage')).toBeNull();
});
