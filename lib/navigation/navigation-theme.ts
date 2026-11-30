// navigation-theme — react-navigation themes whose surfaces match the app's
// own background, so no navigator wrapper ever paints a mismatched color.
//
// react-navigation defaults to its LIGHT theme when no ThemeProvider is
// present, and a navigator paints its scene wrappers with
// `useTheme().colors.background`: a mismatch flashes on every tab switch.
// Both themes take the page colour from the tokens, so they never drift.

import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';

import { COLORS } from '@/lib/theme/tokens';

const darkNavigationTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: COLORS.dark.base,
    card: COLORS.dark.base,
  },
};

const lightNavigationTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: COLORS.light.base,
    card: COLORS.light.base,
  },
};

export function getNavigationTheme(scheme: 'dark' | 'light'): Theme {
  return scheme === 'light' ? lightNavigationTheme : darkNavigationTheme;
}
