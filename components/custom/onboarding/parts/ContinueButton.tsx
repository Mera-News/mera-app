// The Continue every onboarding page shares: a pill centred above the bottom edge, riding the keyboard while it is up.
// Ink when the page may move on, neutral grey when it may not. The flow draws it from the action a step registered (flow/continue.ts).
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '@/lib/theme/tokens';

interface ContinueButtonProps {
    label: string;
    enabled: boolean;
    onPress: () => void;
}

export default function ContinueButton({ label, enabled, onPress }: ContinueButtonProps) {
    const colors = useColors();
    const insets = useSafeAreaInsets();
    // Follows the keyboard's real frame: Continue mounts seconds after a pick (it waits for the news), and
    // RN's Keyboard.isVisible() can still hold the last shown height then, which floated it mid-screen.
    // Open, the inset is taken back so the pill sits 16 above the keyboard, as before.
    return (
        <KeyboardStickyView
            pointerEvents="box-none"
            offset={{ closed: 0, opened: insets.bottom }}
            style={[styles.wrap, { bottom: insets.bottom + 16 }]}
            testID="onboarding-continue-wrap"
        >
            <Pressable
                onPress={enabled ? onPress : undefined}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled: !enabled }}
                style={[
                    styles.button,
                    styles.shadow,
                    { shadowOpacity: enabled ? 0.35 : 0.18 },
                    enabled ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
                testID="onboarding-continue"
            >
                <Text style={[styles.label, { color: enabled ? colors.base : colors.ink3 }]}>{label}</Text>
            </Pressable>
        </KeyboardStickyView>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', start: 0, end: 0, alignItems: 'center' },
    button: {
        minWidth: 200,
        height: 54,
        borderRadius: 27,
        borderWidth: 1,
        paddingHorizontal: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // A shadow is not a theme colour; ScrollToTopFab does the same.
    shadow: { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowRadius: 24, elevation: 8 },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
});
