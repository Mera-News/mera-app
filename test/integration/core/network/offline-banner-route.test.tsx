// The app's offline band is not drawn over the in-app browser, which says offline in its own line.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import { OfflineBannerSlot, SHOW_DELAY_MS, SHOWN_MS } from '@/components/custom/OfflineBanner';
import { useNetworkStore } from '@/lib/stores/network-store';
import { initI18nEn } from '@/test/helpers';

let mockPath = '/logged-in/app_container/feed';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));

beforeAll(initI18nEn);
beforeEach(() => {
    jest.useFakeTimers();
    useNetworkStore.getState().setIsConnected(false);
});
afterEach(() => {
    useNetworkStore.getState().setIsConnected(true);
    jest.useRealTimers();
});

const offlineFor = async (path: string) => {
    mockPath = path;
    await render(<OfflineBannerSlot />);
    await act(async () => {
        jest.advanceTimersByTime(SHOW_DELAY_MS + 10);
    });
};

it('shows the band on a feed route', async () => {
    await offlineFor('/logged-in/app_container/feed');
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
});

it('draws nothing on the browser route', async () => {
    await offlineFor('/logged-in/browser');
    expect(screen.queryByTestId('offline-banner')).toBeNull();
});

const pass = (ms: number) =>
    act(async () => {
        jest.advanceTimersByTime(ms);
    });

// The band lies over the page header, Back and the tabs.
it('goes away after a moment, and comes back for the next outage', async () => {
    await offlineFor('/logged-in/app_container/feed');
    await pass(SHOWN_MS);
    expect(screen.queryByTestId('offline-banner')).toBeNull();

    await act(async () => useNetworkStore.getState().setIsConnected(true));
    await act(async () => useNetworkStore.getState().setIsConnected(false));
    await pass(SHOW_DELAY_MS + 10);
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
});

it('lets its words wrap inside the band', async () => {
    await offlineFor('/logged-in/app_container/feed');
    expect(screen.getByText(/offline|connection/i).props.className).toContain('flex-1');
});
