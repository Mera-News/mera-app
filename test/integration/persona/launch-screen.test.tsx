// The launch: the always-dark native splash, its short fade, and the screen under it.
// Mocked: expo-splash-screen, a native edge.
import * as SplashScreen from 'expo-splash-screen';
import { Platform } from 'react-native';

import appJson from '@/app.json';
import { __resetSplashHoldForTests, holdSplash, isSplashHeld, releaseSplash } from '@/lib/splash-hold';
import { useThemeStore } from '@/lib/theme/theme-store';
import { COLORS } from '@/lib/theme/tokens';

jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => {}), hide: jest.fn(), setOptions: jest.fn() }));

afterEach(() => {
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
