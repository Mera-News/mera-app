// The launch: the native splash's two themes, its short fade, the screen under it, and the theme the
// native windows are told. Mocked: expo-splash-screen and nativewind's scheme setter, native edges.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import React from 'react';
import { Platform } from 'react-native';

import appJson from '@/app.json';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { __resetSplashHoldForTests, holdSplash, isSplashHeld, releaseSplash } from '@/lib/splash-hold';
import { hydrateTheme, THEME_STORAGE_KEY, useThemeStore } from '@/lib/theme/theme-store';
import { COLORS } from '@/lib/theme/tokens';

const mockSetColorScheme = jest.fn();
jest.mock('nativewind', () => ({
    ...jest.requireActual('nativewind'),
    useColorScheme: () => ({ setColorScheme: mockSetColorScheme }),
}));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(async () => {}), hide: jest.fn(), setOptions: jest.fn() }));

afterEach(() => {
    __resetSplashHoldForTests();
    jest.restoreAllMocks();
});

it('has a light and a dark start screen on the page colours', () => {
    const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen') as unknown as [string, { backgroundColor: string; dark: { backgroundColor: string } }];
    expect(plugin[1].backgroundColor).toBe(COLORS.light.base);
    expect(plugin[1].dark.backgroundColor).toBe(COLORS.dark.base);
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

it.each([
    ['the stored choice', async () => AsyncStorage.setItem(THEME_STORAGE_KEY, 'light'), 'light'],
    ['dark when the read fails', async () => void jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk')), 'dark'],
])('tells the native windows nothing before the read, then %s', async (_n, seed, mode) => {
    useThemeStore.setState({ mode: 'dark', hydrated: false });
    mockSetColorScheme.mockClear();
    await seed();
    await render(<GluestackUIProvider />);
    expect(mockSetColorScheme).not.toHaveBeenCalled();
    await act(() => hydrateTheme());
    expect(mockSetColorScheme.mock.calls).toEqual([[mode]]);
});
