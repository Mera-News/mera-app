// The Continue every onboarding page shares: the app's one main button (full width, 20 pt margins, 52 high, no
// shadow), above the bottom edge, riding the keyboard while it is up.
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
    wrap: { position: 'absolute', start: 0, end: 0, paddingHorizontal: 20 },
    button: { minHeight: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
