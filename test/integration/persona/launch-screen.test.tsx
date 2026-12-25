// The launch: the always-dark native splash, its short fade, and the screen under it.
// Mocked: expo-splash-screen, a native edge, and the logo's drawing, which shows its colour.
import { render, renderHook, screen, act, waitFor } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Platform, StyleSheet } from 'react-native';

import LoggedInIndex from '@/app/logged-in/index';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import LoadingMark from '@/components/custom/onboarding/mark/LoadingMark';
import appJson from '@/app.json';
import { __resetSplashHoldForTests, holdSplash, isSplashHeld, isStartScreen, releaseSplash, SplashReleaser, useStartScreen } from '@/lib/splash-hold';
import { useThemeStore } from '@/lib/theme/theme-store';
import { COLORS } from '@/lib/theme/tokens';

jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => {}), hide: jest.fn(), setOptions: jest.fn() }));
jest.mock('@/components/custom/MeraLogo', () => ({
    __esModule: true,
    default: ({ color }: { color?: string }) => {
        const { View } = jest.requireActual('react-native');
        return <View testID="mera-logo" style={{ backgroundColor: color }} />;
    },
}));
jest.mock('@/components/custom/auth/useLoggedInGate', () => ({ useLoggedInGate: () => ({ wipeFailed: false, handleRetry: jest.fn() }) }));

afterEach(() => {
    useThemeStore.setState({ mode: 'dark' });
    __resetSplashHoldForTests();
    jest.restoreAllMocks();
});

it('starts dark whatever the phone says, as the app does until the stored theme is read', () => {
    const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen') as unknown as [string, object];
    expect(plugin[1]).toMatchObject({ image: './assets/icons/splash-icon-light.png', backgroundColor: COLORS.dark.base });
    expect(plugin[1]).not.toHaveProperty('dark');
    expect(useThemeStore.getState().mode).toBe('dark');
});

it('iOS fades the held splash, and screens under it stay still until it goes', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(isSplashHeld()).toBe(false);
    holdSplash();
    expect(SplashScreen.setOptions).toHaveBeenCalledWith({ fade: true, duration: 120 });
    expect(isSplashHeld()).toBe(true);
    releaseSplash('test');
    expect(isSplashHeld()).toBe(false);
});

describe('in the light theme', () => {
    const hidden = { includeHiddenElements: true };
    /** The logo's colour, and the first fill behind it. */
    const look = () => {
        const logo = screen.getAllByTestId('mera-logo', hidden)[0];
        let page = logo.parent;
        while (page && !StyleSheet.flatten(page.props.style)?.backgroundColor) page = page.parent;
        return { logo: StyleSheet.flatten(logo.props.style).backgroundColor, page: StyleSheet.flatten(page?.props.style)?.backgroundColor };
    };
    const dark = { logo: COLORS.dark.ink, page: COLORS.dark.base };
    const pathIs = (p: string) => jest.mocked(usePathname).mockReturnValue(p);
    beforeEach(() => useThemeStore.setState({ mode: 'light' }));

    it.each([
        ['the gate', LoggedInIndex],
        ['the onboarding loading logo', LoadingMark],
    ])('%s is dark while the app starts, and stays so as it fades out', async (_name, Screen) => {
        await render(<Screen />);
        expect(look()).toEqual(dark);
        await act(async () => releaseSplash('route:/logged-in/app_container/feed'));
        expect(look()).toEqual(dark);
        await waitFor(() => expect(isStartScreen()).toBe(false));
        expect(look()).toEqual(dark);
        await screen.unmount();

        // A later gate (after a sign-in) follows the theme.
        await render(<Screen />);
        expect(look().page).toBe(COLORS.light.base);
        expect(look().logo).toBe(COLORS.light.ink);
    });

    it('the start ends with the app or the first onboarding step, not with the splash cap', async () => {
        pathIs('/logged-in');
        const start = await renderHook(() => { SplashReleaser(); return useStartScreen(); });
        await act(async () => releaseSplash('cap'));
        expect(start.result.current).toBe(true);
        pathIs('/logged-in/onboarding');
        await start.rerender({});
        expect(start.result.current).toBe(true);
        pathIs('/logged-in/app_container/feed');
        await start.rerender({});
        await act(async () => {});
        // The fade into the app only begins here: the status bar stays readable on what is still dark.
        expect(start.result.current).toBe(true);
        await waitFor(() => expect(start.result.current).toBe(false));
    });

    it('a crash on the start ends it too', async () => {
        const start = await renderHook(() => useStartScreen());
        await render(<FullScreenErrorFallback error={new Error('x')} resetError={jest.fn()} />);
        await waitFor(() => expect(start.result.current).toBe(false));
    });
});
