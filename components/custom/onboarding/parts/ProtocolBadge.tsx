// The quiet promise under the example profile (canvas badge 1): the Mera mark with a small lock on its
// corner and words beside it, still, one VoiceOver element.
// shortcut: this build has no paired server. When `own-services` merges, a paired reader's subtext must say
// their own server, not their phone.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ProtocolMark } from '@/components/custom/auth/first-launch/ProtocolRulesDialog';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from './BlankSentence';

export default function ProtocolBadge() {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const title = t('onboarding.v2.facts.secured', { protocol: t('meraProtocol.title') });
    const body = t('onboarding.v2.facts.securedBody');
    return (
        <View accessible accessibilityLabel={`${title}, ${body}`} style={[styles.row, { flexDirection: dir.row }]} testID="protocol-badge">
            <ProtocolMark size={34} color={colors.ink2} ground={colors.modalBase} />
            <View style={styles.words}>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.title, { color: colors.ink2 }, dir.text]}>{title}</Text>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.body, { color: colors.ink3 }, dir.text]}>{body}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    row: { alignSelf: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 24 },
    words: { flexShrink: 1 },
    title: { fontSize: 13, lineHeight: 20, fontWeight: '600' },
    body: { fontSize: 13, lineHeight: 20 },
});
