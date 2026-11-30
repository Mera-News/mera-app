// A message screen of its own (Meet Mera, the follow message): Mera's mark big and centred, one line,
// and a button. Not a counted question (no dots). The follow message has a back chevron to the
// country step; Meet Mera has none (Back does nothing there).
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { ROUND_SIZE } from '../parts/RoundButton';

interface MessageStepProps {
    line: string;
    button: string;
    onNext: () => void;
    onBack?: () => void;
    /** The mark runs its live animation (Meet Mera only). */
    live?: boolean;
    testID: string;
    buttonTestID: string;
}

export default function MessageStep({ line, button, onNext, onBack, live = false, testID, buttonTestID }: MessageStepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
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
                <View {...DECORATIVE_ICON_A11Y} style={styles.mark}>
                    <MeraLogo size={96} animated={live} scrollCards={live} />
                </View>
                <Appear rise={0}>
                    <Text style={[styles.line, { color: colors.ink }]}>{line}</Text>
                </Appear>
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
    body: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 28 },
    mark: { alignItems: 'center' },
    line: { fontSize: 24, lineHeight: 32, fontWeight: '600', textAlign: 'center' },
    button: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    buttonText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
});
