// The top bar of every page with dots: back chevron, seven step dots, and on follow2, fact2 and
// Sources a faint Skip at the right. Focus order follows the row: back, step, Skip.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { DOT_COUNT } from '../flow/onboarding-step';

/** The 44 pt touch frame of the top bar's controls (and the message screens' back). */
export const ROUND_SIZE = 44;

interface TopBarProps {
    /** 1 to 7. */
    page: number;
    onBack: () => void;
    onSkip?: () => void;
    /** The first page's back is the language picker (it leaves onboarding for
     *  the language screen), so it draws the translate mark instead of a chevron. */
    backIcon?: 'back' | 'language';
}

export default function TopBar({ page, onBack, onSkip, backIcon = 'back' }: TopBarProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const isLanguage = backIcon === 'language';

    return (
        <View style={[styles.bar, { flexDirection: dir.row }]} testID="onboarding-top-bar">
            <Pressable
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel={isLanguage ? t('language.title') : t('onboarding.v2.top.back')}
                style={styles.icon}
                testID={isLanguage ? 'onboarding-language' : 'onboarding-back'}
            >
                <MaterialIcons
                    {...DECORATIVE_ICON_A11Y}
                    name={isLanguage ? 'translate' : 'chevron-left'}
                    size={isLanguage ? 24 : 28}
                    color={colors.ink2}
                    style={{ transform: [{ scaleX: isLanguage ? 1 : dir.mirror }] }}
                />
            </Pressable>

            <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={t('onboarding.v2.top.step', { current: page, total: DOT_COUNT })}
                style={[styles.dots, { flexDirection: dir.row }]}
                testID="onboarding-step-dots"
            >
                {Array.from({ length: DOT_COUNT }, (_, i) => (
                    <View
                        key={i}
                        style={[
                            styles.dot,
                            { backgroundColor: i + 1 === page ? colors.ink : i + 1 < page ? colors.ink3 : colors.line },
                            i + 1 === page ? styles.current : null,
                        ]}
                    />
                ))}
            </View>

            <View style={styles.spacer} />

            {onSkip ? (
                <Pressable onPress={onSkip} accessibilityRole="button" style={styles.skip} testID="onboarding-skip">
                    <Text style={[styles.skipText, { color: colors.ink3 }]}>{t('onboarding.v2.top.skip')}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { alignItems: 'center', minHeight: ROUND_SIZE, paddingHorizontal: 8, gap: 8 },
    icon: { width: ROUND_SIZE, height: ROUND_SIZE, alignItems: 'center', justifyContent: 'center' },
    dots: { gap: 6, paddingVertical: 12 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    current: { width: 18 },
    spacer: { flex: 1 },
    skip: { minWidth: ROUND_SIZE, height: ROUND_SIZE, paddingStart: 16, paddingEnd: 8, alignItems: 'center', justifyContent: 'center' },
    skipText: { fontSize: 14, lineHeight: 20 },
});
