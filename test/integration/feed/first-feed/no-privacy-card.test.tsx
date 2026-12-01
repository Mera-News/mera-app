// The Feed's list header holds no first-feed privacy card (owner removed it in
// round 2): not on a fresh install, not in the first session, never.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { View } from 'react-native';

import { useStatsCardItem } from '@/components/custom/for-you/DashboardStatsCard';
import { setSetting } from '@/lib/database/services/setting-service';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => () => null);
jest.mock('@/components/custom/nav/PageExplainerSheet', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});

function Header() {
    return useStatsCardItem(false, false) ?? <View testID="no-header" />;
}

beforeAll(initI18nEn);

it('shows no privacy card in the Feed header, even on a fresh install', async () => {
    // What used to open the card: nothing dismissed, no session stamped, the Feed hydrated.
    await setSetting('feed_privacy_intro_dismissed', '');
    await setSetting('feed_privacy_intro_session', '');
    useForYouStore.setState({ suggestionsHydrated: true, lastProcessingRunFinishedAt: null });
    await render(<Header />);
    await act(async () => {
        await new Promise((r) => setTimeout(r, 100));
    });
    expect(screen.queryByTestId('first-feed-card', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText(/Mera is reading today's news for you/)).toBeNull();
});
