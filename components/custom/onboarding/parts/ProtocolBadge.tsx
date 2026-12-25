// The quiet promise under the example profile (canvas badge 1): the Mera mark with a small lock on its
// corner and words beside it, still, one VoiceOver element.
// shortcut: this build has no paired server. When `own-services` merges, a paired reader's subtext must say
// their own server, not their phone.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import MeraLogo from '@/components/custom/MeraLogo';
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
            <View {...DECORATIVE_ICON_A11Y}>
                <MeraLogo size={34} color={colors.ink2} />
                {/* The disc is the sheet's and the page's own fill, so mark and lock read as one. `end`
                    follows a right-to-left layout; onboarding's own flip is set by hand. */}
                <View style={[styles.lock, { backgroundColor: colors.modalBase }, dir.flip ? styles.lockFlipped : styles.lockEnd]}>
                    <MaterialIcons name="lock" size={14} color={colors.ink2} />
                </View>
            </View>
            <View style={styles.words}>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.title, { color: colors.ink2 }, dir.text]}>{title}</Text>
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.body, { color: colors.ink3 }, dir.text]}>{body}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    row: { alignSelf: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 24 },
    lock: { position: 'absolute', bottom: -2, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    lockEnd: { end: -3 },
    lockFlipped: { start: -3 },
    words: { flexShrink: 1 },
    title: { fontSize: 13, lineHeight: 20, fontWeight: '600' },
    body: { fontSize: 13, lineHeight: 20 },
});
