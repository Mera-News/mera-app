import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { COLORS, useThemeMode, type ThemeMode } from '@/lib/theme/tokens';

interface ModalMaterialProps {
    style?: StyleProp<ViewStyle>;
    /** Paint one theme's fill whatever the app theme is (the first-launch download notice passes 'light'). */
    scheme?: ThemeMode;
}

/** The fill of every modal and sheet: flat `modalBase`, absolute-filling its container. */
export default function ModalMaterial({ style, scheme }: ModalMaterialProps) {
    const appMode = useThemeMode();
    const mode = scheme ?? appMode;
    return (
        <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: COLORS[mode].modalBase }, style]}
        />
    );
}
