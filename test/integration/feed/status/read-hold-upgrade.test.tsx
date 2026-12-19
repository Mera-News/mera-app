// The read hold's ONE upgrade button (ReadHoldUpgradeButton, level 1 of the counts card, the
// not-read tail block) and the level-2 actions left under the chevron.
// Real stores and read hold; faked at the edges: the RevenueCat SDK (setup mock), the paywall
// chokepoint (its own suite covers it) and the on-device requirements probe.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import React from 'react';
import ReadHoldUpgradeButton from '@/components/custom/for-you/ReadHoldUpgradeButton';
import { FeedStatusActions } from '@/components/custom/for-you/FeedStatusDetails';
import { resetFeedViewPrefs, setFeedShow, setFeedView } from '@/components/custom/feed/feed-view-prefs';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { router } from 'expo-router';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native-reanimated', () => {
    const { View, Text } = require('react-native');
    return {
        __esModule: true,
        default: { View, Text },
        Easing: require('react-native').Easing,
        FadeInDown: {},
        FadeOutUp: {},
        useReducedMotion: () => true,
    };
});
jest.mock('@/lib/mera-protocol-toolkit/core/systemRequirements', () => ({
    checkRequirements: jest.fn(() => Promise.resolve({ supported: false })),
}));

jest.setTimeout(60_000);

const originalOS = Platform.OS;

beforeAll(async () => {
    await initI18nEn();
});

beforeEach(async () => {
    resetFeedViewPrefs();
    useSubscriptionStore.getState().reset();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
    await setReadHold({ resetAt: Date.now() + 2 * 3_600_000 });
});

afterEach(() => {
    resetReadHold();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS, writable: true });
});

describe('the upgrade button', () => {
    it('shows See plans while held on Starter and opens Manage plan', async () => {
        useSubscriptionStore.setState({ serverTier: 'starter' });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        const button = await view.findByTestId('feed-status-upgrade');
        expect(view.getByText('See plans')).toBeTruthy();
        await fireEvent.press(button);
        expect(router.push).toHaveBeenCalledWith('/logged-in/preferences/manage-subscription');
    });

    it('offers the Individual trial only when the server says this reader is eligible', async () => {
        useSubscriptionStore.setState({ serverTier: 'starter', trialOffer: { eligible: true, days: 30, endsAt: null } });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.getByText('Try Individual free for 30 days')).toBeTruthy();
        useSubscriptionStore.setState({ trialOffer: { eligible: false, days: 30, endsAt: null } });
        await waitFor(() => expect(view.getByText('See plans')).toBeTruthy());
    });

    it('is not shown while Mera AI is off (the locked screen owns the button)', async () => {
        useSubscriptionStore.setState({ serverTier: 'none' });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.queryByTestId('feed-status-upgrade')).toBeNull();
    });

    it('is not shown while the store has sold a higher plan the server has not confirmed (no second paywall)', async () => {
        useSubscriptionStore.setState({ serverTier: 'starter', tier: 'individual' });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.queryByTestId('feed-status-upgrade')).toBeNull();
    });

    it('is not shown to Professional', async () => {
        useSubscriptionStore.setState({ serverTier: 'professional' });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.queryByTestId('feed-status-upgrade')).toBeNull();
    });

    it('is not shown on this phone, which is never held', async () => {
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.queryByTestId('feed-status-upgrade')).toBeNull();
    });

    it('is not shown before the hold', async () => {
        resetReadHold();
        const view = await render(<ReadHoldUpgradeButton testID="feed-status-upgrade" />);
        expect(view.queryByTestId('feed-status-upgrade')).toBeNull();
    });
});

describe('the level-2 actions at the hold', () => {
    it('no longer carry See plans (level 1 owns the upgrade)', async () => {
        const view = await render(<FeedStatusActions mode="limited" />);
        expect(view.queryByTestId('feed-status-see-plans')).toBeNull();
    });

    it('offer Show all articles under Mera\'s picks and the Sectioned view, not under All', async () => {
        const view = await render(<FeedStatusActions mode="limited" />);
        expect(view.queryByTestId('feed-status-show-all')).toBeNull();
        for (const apply of [() => setFeedShow('picks')]) {
            resetFeedViewPrefs();
            apply();
            await view.rerender(<FeedStatusActions mode="limited" />);
            expect(view.getByTestId('feed-status-show-all')).toBeTruthy();
        }
        resetFeedViewPrefs();
        setFeedView('sectioned');
        await view.rerender(<FeedStatusActions mode="limited" />);
        expect(view.getByTestId('feed-status-show-all')).toBeTruthy();
    });
});
