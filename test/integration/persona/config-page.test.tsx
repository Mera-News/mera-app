// For you > Config: what steers the Feed, moved out of Settings, and the old routes that led there.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { router } from 'expo-router';
import React from 'react';

import FactsRoute from '@/app/logged-in/app_container/feed/facts';
import LocationsRoute from '@/app/logged-in/app_container/feed/locations';
import FeedAlgorithmRoute from '@/app/logged-in/app_container/you/feed-algorithm';
import DisplaySettingsScreen from '@/components/custom/config-mera/DisplaySettingsScreen';
import { resetFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import { consumePendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import ConfigPage from '@/components/custom/you/ConfigPage';
import { getSetting } from '@/lib/database/services/setting-service';
import { parseFeedAlgo } from '@/lib/feed-ordering/feed-algo';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canDismiss: jest.fn(() => false), dismissAll: jest.fn() },
    useIsFocused: () => true,
}));

// The text-size sheet's Modal pulls a native spec jest cannot load.
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));

const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;

beforeAll(initI18nEn);
beforeEach(() => {
    resetFeedViewPrefs();
    resetPendingPage();
});

it('opens Publications and Changes to your profile', async () => {
    await render(<ConfigPage header={header} />);
    await act(async () => void fireEvent.press(screen.getByText('Publications')));
    await act(async () => void fireEvent.press(screen.getByText('Changes to your profile')));
    expect(jest.mocked(router.push).mock.calls.map(([href]) => href)).toEqual([
        '/logged-in/app_container/feed/sources',
        '/logged-in/app_container/feed/activity',
    ]);
});

it('each switch writes the row Settings wrote', async () => {
    await render(<ConfigPage header={header} />);
    await act(async () => void fireEvent(screen.getByTestId('config-auto-insert'), 'valueChange', false));
    await act(async () => void fireEvent(screen.getByTestId('feed-minimap-switch'), 'valueChange', true));
    await waitFor(async () => expect(parseFeedAlgo(await getSetting('feed_algo'))).toEqual({ autoInsert: false }));
    expect(screen.getByTestId('config-auto-insert').props.value).toBe(false);
    expect(screen.getByTestId('feed-minimap-switch').props.value).toBe(true);
    await waitFor(async () => expect(await getSetting('feed_minimap')).toBe('true'));
});

it('Settings no longer has either one', async () => {
    await render(<DisplaySettingsScreen onBack={() => {}} />);
    expect(screen.queryByTestId('feed-minimap-switch')).toBeNull();
    const settings = fs.readFileSync(
        path.resolve(__dirname, '../../../components/custom/config-mera/AppPreferencesTab.tsx'),
        'utf8',
    );
    expect(settings).not.toContain('feed-algorithm');
});

it.each([
    ['Facts', FactsRoute, 'profile'],
    ['Locations', LocationsRoute, 'profile'],
    ['Feed algorithm', FeedAlgorithmRoute, 'config'],
])('an old link to %s lands right', async (_name, Route, page) => {
    await render(<Route />);
    expect(consumePendingPage('feed')?.page).toBe(page);
});
