// A message screen of its own (Meet Mera, the follow message; canvas 06 and 09b): Mera's big animated
// mark centred, one centred line under it, then a button. Not a counted question (no dots).
// The mark fades in with a 6 pt rise over 400 ms and the line follows 150 ms later; Lite and Reduce
// Motion show both at once. The follow message has a back chevron to the country step; Meet Mera has
// none (Back does nothing there).
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import Animated, { Easing, withDelay, withTiming } from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { ROUND_SIZE } from '../parts/RoundButton';
const LINE = 36;
const REVEAL_MS = 400;
const LINE_DELAY_MS = 150;

/**
 * Fade in with a 6 pt rise over 400 ms (owner, canvas 06 and 09b). Its own worklet because the kit's
 * Appear is 220 ms and still fades in Lite, where this screen shows at once (owner).
 */
const reveal = (delay: number) => () => {
    'worklet';
    const config = { duration: REVEAL_MS, easing: Easing.out(Easing.cubic) };
    return {
        initialValues: { opacity: 0, transform: [{ translateY: 6 }] },
        animations: {
            opacity: withDelay(delay, withTiming(1, config)),
            transform: [{ translateY: withDelay(delay, withTiming(0, config)) }],
        },
    };
};

interface MessageStepProps {
    line: string;
    button: string;
    onNext: () => void;
    onBack?: () => void;
    testID: string;
    buttonTestID: string;
}

export default function MessageStep({ line, button, onNext, onBack, testID, buttonTestID }: MessageStepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const moves = useMotionAllowed();
    return (
        <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]} testID={testID}>
            <View style={[styles.top, { flexDirection: dir.row }]}>
                {onBack ? (
                    <Pressable
                        onPress={onBack}
                        accessibilityRole="button"
                        accessibilityLabel={t('onboarding.v2.top.back')}
                        style={styles.back}
                        testID="onboarding-back"
                    >
                        <MaterialIcons
                            {...DECORATIVE_ICON_A11Y}
                            name="chevron-left"
                            size={28}
                            color={colors.ink2}
                            style={{ transform: [{ scaleX: dir.mirror }] }}
                        />
                    </Pressable>
                ) : null}
            </View>
            <View style={styles.body}>
                <Animated.View {...DECORATIVE_ICON_A11Y} entering={moves ? reveal(0) : undefined} style={styles.mark}>
                    <MeraLogo size={96} animated scrollCards />
                </Animated.View>
                <Animated.Text
                    entering={moves ? reveal(LINE_DELAY_MS) : undefined}
                    style={[styles.line, { color: colors.ink }, dir.flip ? { writingDirection: dir.text.writingDirection } : null]}
                    testID={`${testID}-line`}
                >
                    {line}
                </Animated.Text>
            </View>
            <Pressable
                onPress={onNext}
                accessibilityRole="button"
                style={[styles.button, { backgroundColor: colors.ink }]}
                testID={buttonTestID}
            >
                <Text style={[styles.buttonText, { color: colors.base }]}>{button}</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, paddingHorizontal: 20 },
    top: { minHeight: ROUND_SIZE },
    back: { width: ROUND_SIZE, height: ROUND_SIZE, alignItems: 'center', justifyContent: 'center', marginStart: -12 },
    body: { flex: 1, justifyContent: 'center', gap: 28 },
    mark: { alignSelf: 'center' },
    line: { fontSize: 24, lineHeight: LINE, fontWeight: '600', textAlign: 'center' },
    button: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, lineHeight: 26, fontWeight: '600' },
});
