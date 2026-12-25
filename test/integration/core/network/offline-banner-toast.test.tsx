// The offline band and the toast deck are both pinned under the status bar: while the band shows,
// the deck starts below it, and the band's amber text sits on a surface it can be read on.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { OfflineBannerSlot, SHOW_DELAY_MS, SHOWN_MS } from '@/components/custom/OfflineBanner';
import ToastDeck from '@/components/custom/toast/ToastDeck';
import MeraToast from '@/components/custom/toast/MeraToast';
import { useNetworkStore } from '@/lib/stores/network-store';
import { resetToastQueue, show } from '@/lib/toast/toast-queue';
import { initI18nEn, useStrictClock } from '@/test/helpers';

jest.mock('expo-router', () => ({ usePathname: () => '/logged-in/app_container/feed' }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: require('react-native').View }));

beforeAll(initI18nEn);
beforeEach(() => {
    useStrictClock('2026-12-26T09:00:00Z');
    resetToastQueue();
});
afterEach(() => {
    resetToastQueue();
    useNetworkStore.getState().setIsConnected(true);
});

const pass = (ms: number) =>
    act(async () => {
        jest.advanceTimersByTime(ms);
    });
const deckTop = () => StyleSheet.flatten(screen.getByTestId('toast-deck').props.style).top as number;

it('drops the toast deck below the band while it shows, and puts it back after', async () => {
    await render(
        <View>
            <OfflineBannerSlot />
            <ToastDeck />
        </View>,
    );
    await act(async () => {
        show({ id: 'net', duration: null, render: () => <MeraToast tone="error" title="Network Error" /> });
    });
    const resting = deckTop();

    await act(async () => useNetworkStore.getState().setIsConnected(false));
    await pass(SHOW_DELAY_MS + 10);
    await fireEvent(screen.getByTestId('offline-banner'), 'layout', { nativeEvent: { layout: { height: 60 } } });
    const bandTop = StyleSheet.flatten(screen.getByTestId('offline-banner-slot').props.style).top as number;
    expect(deckTop()).toBeGreaterThanOrEqual(bandTop + 60);

    await pass(SHOWN_MS);
    expect(deckTop()).toBe(resting);
});

it('draws the band on the surface colour, where its amber text reads (theme-contrast holds warning-400 to 4.5:1)', async () => {
    await render(<OfflineBannerSlot />);
    await act(async () => useNetworkStore.getState().setIsConnected(false));
    await pass(SHOW_DELAY_MS + 10);
    expect(screen.getByTestId('offline-banner').props.className).toContain('bg-surface');
    expect(screen.getByTestId('offline-banner').props.className).not.toContain('bg-warning');
});
