// The round arrow (44 pt): beside a sentence, and the top bar's Next. Disabled is neutral grey,
// never a dimmed accent (persona UI rule). The arrow points the reading direction.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export const ROUND_SIZE = 44;

interface RoundButtonProps {
    onPress: () => void;
    enabled: boolean;
    label: string;
    /** Read when disabled: what is still missing. */
    hint?: string;
    icon?: 'arrow-forward' | 'arrow-upward' | 'check';
    /** 36 pt in the top bar; the touch area stays 44. */
    size?: number;
    testID?: string;
}

export default function RoundButton({ onPress, enabled, label, hint, icon = 'arrow-forward', size = ROUND_SIZE, testID }: RoundButtonProps) {
    const colors = useColors();
    const { mirror } = useOnboardingDirection();
    // The touch frame is always 44 pt; a smaller disc pulls its frame back with negative margins
    // (hitSlop would not change the rect an accessibility frame check measures).
    const pull = -Math.max(0, (ROUND_SIZE - size) / 2);
    return (
        <Pressable
            onPress={enabled ? onPress : undefined}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={enabled ? undefined : hint}
            accessibilityState={{ disabled: !enabled }}
            testID={testID}
            style={[styles.frame, { margin: pull }]}
        >
            <View
                style={[
                    styles.round,
                    {
                        width: size,
                        height: size,
                        borderRadius: size / 2,
                        backgroundColor: enabled ? colors.ink : colors.surfaceRaised,
                        borderColor: enabled ? colors.ink : colors.line,
                    },
                ]}
            >
                <MaterialIcons
                    {...DECORATIVE_ICON_A11Y}
                    name={icon}
                    size={Math.round(size * 0.5)}
                    color={enabled ? colors.base : colors.ink3}
                    style={icon === 'arrow-forward' ? { transform: [{ scaleX: mirror }] } : undefined}
                />
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    frame: { width: ROUND_SIZE, height: ROUND_SIZE, alignItems: 'center', justifyContent: 'center' },
    round: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
