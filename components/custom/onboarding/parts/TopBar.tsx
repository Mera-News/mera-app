// The question steps' top bar: back chevron, five step dots, and on Follow and Facts a counter
// "n/3" with a small round Next that lights at 3; on Sources a Skip that turns into Next.
// Focus order follows the row (decision 15): back, step, counter, Next.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { toastManager } from '@/lib/toast-manager';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { QUESTION_COUNT } from '../flow/onboarding-step';
import RoundButton, { ROUND_SIZE } from './RoundButton';

export type TopBarAction =
    | { kind: 'next'; enabled: boolean; onPress: () => void; left: number; lockedToast?: string }
    | { kind: 'skip'; onPress: () => void };

interface TopBarProps {
    /** 1 to 5. */
    question: number;
    onBack: () => void;
    counter?: { count: number; total: number };
    action?: TopBarAction;
}

export default function TopBar({ question, onBack, counter, action }: TopBarProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();

    // A counter change is announced, not only redrawn (decision 15).
    const shown = useRef(counter?.count);
    useEffect(() => {
        if (!counter || shown.current === counter.count) return;
        shown.current = counter.count;
        AccessibilityInfo.announceForAccessibility(t('onboarding.v2.top.counterA11y', counter));
    }, [counter, t]);

    return (
        <View style={[styles.bar, { flexDirection: dir.row }]} testID="onboarding-top-bar">
            <Pressable
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel={t('onboarding.v2.top.back')}
                style={styles.icon}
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

            <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={t('onboarding.v2.top.step', { current: question, total: QUESTION_COUNT })}
                style={[styles.dots, { flexDirection: dir.row }]}
                testID="onboarding-step-dots"
            >
                {Array.from({ length: QUESTION_COUNT }, (_, i) => (
                    <View
                        key={i}
                        style={[styles.dot, { backgroundColor: i + 1 === question ? colors.ink : i + 1 < question ? colors.ink3 : colors.line }]}
                    />
                ))}
            </View>

            <View style={styles.spacer} />

            {counter ? (
                <Text
                    accessibilityLabel={t('onboarding.v2.top.counterA11y', counter)}
                    style={[styles.counter, { color: colors.ink2 }]}
                    testID="onboarding-counter"
                >
                    {t('onboarding.v2.top.counter', counter)}
                </Text>
            ) : null}

            {action?.kind === 'next' ? (
                <View>
                    <RoundButton
                        size={32}
                        enabled={action.enabled}
                        onPress={action.onPress}
                        label={t('onboarding.v2.top.next')}
                        hint={t('onboarding.v2.top.nextLocked', { left: action.left })}
                        testID="onboarding-next"
                    />
                    {/* Locked Next keeps its grey look but answers a tap with the step's toast. Screen
                        readers skip this layer: they reach the button below, disabled, with its hint. */}
                    {!action.enabled && action.lockedToast ? (
                        <Pressable
                            accessible={false}
                            accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                            hitSlop={6}
                            onPress={() => toastManager.showInfo(action.lockedToast!)}
                            style={StyleSheet.absoluteFill}
                            testID="onboarding-next-locked"
                        />
                    ) : null}
                </View>
            ) : action?.kind === 'skip' ? (
                <Pressable onPress={action.onPress} accessibilityRole="button" style={styles.skip} testID="onboarding-skip">
                    <Text style={[styles.skipText, { color: colors.ink2 }]}>{t('onboarding.v2.top.skip')}</Text>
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
    spacer: { flex: 1 },
    counter: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
    skip: { minWidth: ROUND_SIZE, minHeight: ROUND_SIZE, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
    skipText: { fontSize: 15, fontWeight: '600' },
});
