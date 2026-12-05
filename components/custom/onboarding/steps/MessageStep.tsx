// A message screen of its own (Meet Mera, the follow message; canvas 06 and 09b): Mera's big animated
// mark centred, one centred line under it, then a button. Not a counted question (no dots).
// The mark fades in with a 6 pt rise over 400 ms and the line follows 150 ms later; Lite and Reduce
// Motion show both at once. The follow message has a back chevron to the country step; Meet Mera has
// none (Back does nothing there). The recap shows the Mera button itself (still, not tappable) in place
// of the big mark, so a reader learns where to add more once in the app; still one mark on the screen.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { meraButtonColors, meraButtonEdge, useMeraButtonLook } from '@/components/custom/mera-button/look';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import Animated from 'react-native-reanimated';
import { appearIn } from '@/components/ui/appear/presets';

import { useMotionAllowed } from '@/lib/motion-gate';
import { MERA_BUTTON_SIZE } from '@/lib/navigation/tab-bar';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { ROUND_SIZE } from '../parts/TopBar';

const LINE = 36;
/** The floating Mera button's own mark size in its disc. */
const DISC_MARK = 38;

interface MessageStepProps {
    line: string;
    button: string;
    onNext: () => void;
    onBack?: () => void;
    testID: string;
    buttonTestID: string;
    /** 'button' draws the floating Mera button instead of the big animated mark (the recap). */
    mark?: 'logo' | 'button';
}

/** A still copy of the floating Mera button, in the reader's look. */
function MeraButtonPicture() {
    const colors = useColors();
    const theme = useThemeMode();
    const look = useMeraButtonLook();
    const { disc, mark } = meraButtonColors(look);
    return (
        <View
            style={[styles.disc, { backgroundColor: disc }, meraButtonEdge(look, theme, colors.line)]}
            testID="onboarding-mera-button-picture"
        >
            <MeraLogo size={DISC_MARK} color={mark} animated={false} />
        </View>
    );
}

export default function MessageStep({ line, button, onNext, onBack, testID, buttonTestID, mark = 'logo' }: MessageStepProps) {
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
                <Animated.View {...DECORATIVE_ICON_A11Y} entering={moves ? appearIn() : undefined} style={styles.mark}>
                    {mark === 'button' ? <MeraButtonPicture /> : <MeraLogo size={96} animated scrollCards />}
                </Animated.View>
                <Animated.Text
                    entering={moves ? appearIn() : undefined}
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
    disc: { width: MERA_BUTTON_SIZE, height: MERA_BUTTON_SIZE, borderRadius: MERA_BUTTON_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
    line: { fontSize: 24, lineHeight: LINE, fontWeight: '600', textAlign: 'center' },
    button: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, lineHeight: 26, fontWeight: '600' },
});
