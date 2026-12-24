// The publication's preference under its identity: ONE dropdown (owner). No
// preference (a dashed circle), Not preferred (red, no-entry), Preferred
// (green, the cards' star) and Subscribed (gold, seal; it counts as Preferred,
// with no Preferred row of its own). The chip wears the chosen option's glyph
// and colour. Preferred and Not preferred write the same
// `publication_preferences` rows as Profile > Publications; Subscribed is its
// own table (`usePublicationPage.setFeedChoice` does the moves). A star
// inherited from a preferred country reads as Preferred in grey.

import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import type { PublicationFeedChoice } from './usePublicationPage';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

const GLYPH = 15;

const LABEL_KEY = {
    none: 'publicationPage.noPreference',
    muted: 'publicationPage.notPreferred',
    prioritised: 'publicationPage.preferred',
    subscribed: 'publicationPage.subscribed',
} as const;

interface PublicationFeedControlProps {
    readonly choice: PublicationFeedChoice;
    /** The country the star comes from: Preferred in grey, and its line under the chip. */
    readonly inheritedFrom?: string | null;
    /** The publication's name, for the chip's spoken label. */
    readonly displayName?: string;
    /** False without a publisher id: a subscription is keyed on one. */
    readonly canSubscribe: boolean;
    readonly busy?: boolean;
    readonly onChange: (next: PublicationFeedChoice) => void;
    /** The menu is fully gone, so a card may open now. */
    readonly onClosed?: () => void;
    readonly testID?: string;
}

const PublicationFeedControl: React.FC<PublicationFeedControlProps> = ({
    choice,
    inheritedFrom = null,
    displayName = '',
    canSubscribe,
    busy = false,
    onChange,
    onClosed,
    testID,
}) => {
    const { t } = useTranslation();
    const c = useColors();
    const options: readonly PublicationFeedChoice[] =
        canSubscribe || choice === 'subscribed' ? ['none', 'muted', 'prioritised', 'subscribed'] : ['none', 'muted', 'prioritised'];
    const inkOf = useCallback(
        (o: PublicationFeedChoice) =>
            o === 'muted' ? c.negative : o === 'prioritised' ? (inheritedFrom ? c.ink3 : c.positive) : o === 'subscribed' ? c.warning : undefined,
        [c, inheritedFrom],
    );
    const glyphOf = useCallback(
        (o: PublicationFeedChoice) => {
            const ink = inkOf(o) ?? c.ink2;
            if (o === 'none') return <View style={[styles.dashed, { borderColor: ink }]} />;
            if (o === 'muted') return <MaterialIcons name="do-not-disturb-on" size={GLYPH} color={ink} />;
            if (o === 'prioritised') return <MaterialIcons name="star" size={GLYPH} color={ink} />;
            return <MaterialCommunityIcons name="seal" size={GLYPH} color={ink} />;
        },
        [c, inkOf],
    );
    const labelOf = useCallback((o: PublicationFeedChoice) => t(LABEL_KEY[o]), [t]);
    const a11yLabelOf = useCallback(
        (o: PublicationFeedChoice) => {
            const label = t('publicationPage.prefA11y', { publisher: displayName, choice: labelOf(o) });
            return o === 'muted' ? `${label}. ${t('publicationPage.notPreferHint')}` : label;
        },
        [t, displayName, labelOf],
    );

    return (
        <View testID={testID} style={styles.column}>
            <InlineChoiceChip
                options={options}
                value={choice}
                labelOf={labelOf}
                a11yLabelOf={a11yLabelOf}
                onChange={onChange}
                onClosed={onClosed}
                glyphOf={glyphOf}
                inkOf={inkOf}
                disabled={busy}
                a11ySuffix={inheritedFrom ? `, ${t('publicationPage.includedWith', { country: inheritedFrom })}` : ''}
                menuAlign="leading"
                rowRole="radio"
                testID="publication-pref"
            />
            {inheritedFrom ? (
                <Text size="xs" style={{ color: c.ink3 }}>
                    {t('publicationPage.includedWith', { country: inheritedFrom })}
                </Text>
            ) : null}
        </View>
    );
};

const styles = StyleSheet.create({
    column: { alignItems: 'center', rowGap: 8 },
    // No dashed circle glyph in MaterialIcons or MCI: a 14pt dashed ring.
    dashed: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderStyle: 'dashed' },
});

export default PublicationFeedControl;
