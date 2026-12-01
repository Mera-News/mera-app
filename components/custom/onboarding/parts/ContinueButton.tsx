// The Continue every onboarding page shares: a pill centred above the bottom edge (or the keyboard),
// or full width with no shadow when the page asks (`wide`). Ink when the page may move on, neutral
// grey when it may not. The flow draws it from the action a step registered (flow/continue.ts).
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '@/lib/theme/tokens';

import { useKeyboardHeight } from '../flow/use-keyboard-up';

interface ContinueButtonProps {
    label: string;
    enabled: boolean;
    onPress: () => void;
    /** Full width, pinned to the bottom, no shadow (Notifications). */
    wide?: boolean;
}

export default function ContinueButton({ label, enabled, onPress, wide }: ContinueButtonProps) {
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const keyboard = useKeyboardHeight();
    return (
        <View pointerEvents="box-none" style={[styles.wrap, wide ? styles.wrapWide : null, { bottom: (keyboard > 0 ? keyboard : insets.bottom) + 16 }]}>
            <Pressable
                onPress={enabled ? onPress : undefined}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled: !enabled }}
                style={[
                    styles.button,
                    wide ? styles.buttonWide : [styles.shadow, { shadowOpacity: enabled ? 0.35 : 0.18 }],
                    enabled ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
                testID="onboarding-continue"
            >
                <Text style={[styles.label, { color: enabled ? colors.base : colors.ink3 }]}>{label}</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', start: 0, end: 0, alignItems: 'center' },
    wrapWide: { paddingHorizontal: 24 },
    button: {
        minWidth: 200,
        height: 54,
        borderRadius: 27,
        borderWidth: 1,
        paddingHorizontal: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    buttonWide: { width: '100%', minWidth: 0 },
    // A shadow is not a theme colour; ScrollToTopFab does the same.
    shadow: { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowRadius: 24, elevation: 8 },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
});
