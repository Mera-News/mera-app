// Mera read the sentence differently: its reading, with the reader's own words one button away.
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from './BlankSentence';

interface Props {
    suggestion: string;
    onKeep: () => void;
    onUse: () => void;
}

export default function DidYouMean({ suggestion, onKeep, onUse }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const title = useRef<React.ComponentRef<typeof View>>(null);
    // It appears under the field after a check: a screen reader is taken to it.
    useEffect(() => {
        if (title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
    }, []);

    const button = (testID: string, label: string, onPress: () => void, filled: boolean) => (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={[styles.button, filled ? { backgroundColor: colors.ink, borderColor: colors.ink } : { borderColor: colors.line }]}
            testID={testID}
        >
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: filled ? colors.base : colors.ink }]}>{label}</Text>
        </Pressable>
    );

    return (
        <View style={[styles.box, { borderColor: colors.line }]} testID="setup-fact-suggestion">
            <View ref={title} accessible>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.title, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.facts.didYouMean')}</Text>
            </View>
            <TranslatableDynamic
                text={suggestion}
                textLanguage="en"
                maxFontSizeMultiplier={SHEET_MAX_SCALE}
                style={{ ...styles.suggestion, color: colors.ink, ...dir.text }}
                failedGlyph="decorative"
            />
            <View style={[styles.buttons, { flexDirection: dir.row }]}>
                {button('setup-fact-suggestion-keep', t('onboarding.v2.facts.keepMine'), onKeep, false)}
                {button('setup-fact-suggestion-use', t('onboarding.v2.facts.useThis'), onUse, true)}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    box: { borderWidth: 1, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
    title: { fontSize: 14, lineHeight: 20 },
    suggestion: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
    buttons: { gap: 8, paddingTop: 4 },
    button: { flex: 1, minHeight: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 8 },
    label: { fontSize: 15, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
});
