// One source row for onboarding's "Publications I read" and You > Sources (owner: one look for both): the name
// set large like a masthead, a hairline under it, the star at the end. A search hit names its country under the
// name, since publishers in different countries can share a name. In onboarding (no `onPress`) a tap
// anywhere on the row stars or unstars it. In Sources the body opens the publication page and the controls
// (Subscribed badge, star, Not preferred, or a stored country's ×) are SIBLINGS of the body, because
// VoiceOver cannot reach a button nested in a row. The Explore setup sheet adds three looks: a country's flag
// before its name, a drag grip at the start (`leading`, decorative; VoiceOver moves the row with its
// earlier/later actions), and a + (`onAdd`) or a red minus (`removeLook: 'minus'`) at the end.
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { useTranslation } from 'react-i18next';

import TapPressable from '@/components/custom/cards/TapPressable';
import { alpha3ToAlpha2, flagForAlpha2 } from '@/components/custom/locations/location-display';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { shownRegion } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';

import { localizedCountryName } from './country-search';
import { RowControl } from './PublicationControlRow';

const ROW = 52;
const ICON = 22;
const STAR = 26;
const PRESSED_OPACITY = 0.6;
const PRESS_DELAY_MS = 130;

export interface SourceRowProps {
    /** The RAW name; the row shows its display form. */
    readonly rawName: string;
    /** The publisher's country, shown under the name (search hits, Settings' tagged rows). */
    readonly country?: { readonly alpha3: string; readonly name: string } | null;
    readonly starred?: boolean;
    /** Shown, never tapped: Subscribed is set on the publication's page. */
    readonly subscribed?: boolean;
    /** The country the star comes from: grey, opens help, never toggles. */
    readonly inheritedFrom?: string | null;
    readonly notPreferred?: boolean;
    readonly busy?: boolean;
    readonly onStar?: (shownAs: string) => void;
    readonly onNotPreferred?: (shownAs: string) => void;
    /** Instead of the star: a stored country row, which only comes off. */
    readonly onRemove?: (shownAs: string) => void;
    /** Opens the page. Absent (onboarding): a row tap stars it. */
    readonly onPress?: () => void;
    /** A country row: its flag before the name. */
    readonly flagAlpha2?: string | null;
    /** Drawn before the name, decorative (the sheet's drag grip). */
    readonly leading?: React.ReactNode;
    /** A + at the end (a country suggestion). */
    readonly onAdd?: (shownAs: string) => void;
    /** `onRemove`'s look: the stored country's × (default) or the sheet's red minus. */
    readonly removeLook?: 'x' | 'minus';
    /** VoiceOver actions on the row's name (the sheet's earlier/later). */
    readonly accessibilityActions?: readonly AccessibilityActionInfo[];
    readonly onAccessibilityAction?: (e: AccessibilityActionEvent) => void;
    readonly testID: string;
    /** Show `rawName` as written: a name looked up for display is sent to the server. */
    readonly verbatim?: boolean;
    /** Where the text stops growing with the system size (setup's rows). */
    readonly maxScale?: number;
}

/** A town: its province and country under its name, and the name never leaves the phone for display. */
export function PlaceRow({
    town,
    name = town.city,
    listed,
    ...props
}: Omit<SourceRowProps, 'rawName' | 'country' | 'verbatim'> & {
    readonly town: { readonly countryCode: string; readonly region: string | null; readonly city: string };
    /** A region's own name: it has no town. */
    readonly name?: string;
    /** The towns listed with it, to tell two of one name apart. */
    readonly listed?: readonly { readonly countryCode: string; readonly region: string | null; readonly city: string }[];
}) {
    const appLanguage = useAppLanguage();
    const alpha3 = alpha2ToAlpha3(town.countryCode) ?? town.countryCode;
    const inside = [town.city ? shownRegion(town, listed) : null, localizedCountryName(alpha3, appLanguage)].filter(Boolean).join(', ');
    return <SourceRow {...props} rawName={name} verbatim country={{ alpha3, name: inside }} />;
}

export default function SourceRow({
    verbatim = false,
    rawName,
    country,
    starred = false,
    subscribed = false,
    inheritedFrom,
    notPreferred = false,
    busy = false,
    onStar,
    onNotPreferred,
    onRemove,
    onPress,
    flagAlpha2,
    leading,
    onAdd,
    removeLook = 'x',
    accessibilityActions,
    onAccessibilityAction,
    testID,
    maxScale,
}: SourceRowProps) {
    const { t } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const shown = useDisplayPublication(verbatim ? '' : rawName.trim()) || rawName;
    const [pressed, setPressed] = useState(false);
    const lit = starred || !!inheritedFrom;
    const starIcon = (
        <MaterialIcons name={lit ? 'star' : 'star-border'} size={STAR} color={inheritedFrom ? c.ink3 : starred ? c.accentMark : c.ink3} />
    );
    const frame = [styles.row, { borderBottomColor: c.line, flexDirection: dir.row }];
    const flag = flagAlpha2 ? flagForAlpha2(flagAlpha2) : '';
    const title = (
        <Text style={[styles.name, country ? styles.fixed : null, { color: notPreferred ? c.ink3 : c.ink }, dir.text]} numberOfLines={1} maxFontSizeMultiplier={maxScale}>
            {flag ? `${flag} ` : ''}
            {shown}
        </Text>
    );
    const name = country ? (
        <View style={styles.flex}>
            {title}
            <Text style={[styles.country, { color: c.ink3 }, dir.text]} numberOfLines={1} maxFontSizeMultiplier={maxScale} testID={`${testID}-country`}>
                {[flagForAlpha2(alpha3ToAlpha2(country.alpha3)), country.name].filter(Boolean).join(' ')}
            </Text>
        </View>
    ) : (
        title
    );
    const named = country ? `${shown}, ${country.name}` : shown;
    // A town's + and minus say which town: two can share a name.
    const controlName = verbatim ? named : shown;

    if (!onPress && onStar) {
        return (
            <Pressable
                testID={testID}
                onPress={() => onStar?.(shown)}
                disabled={busy || !onStar}
                accessibilityRole="button"
                accessibilityLabel={t(starred ? 'onboarding.v2.sources.unpickA11y' : 'onboarding.v2.sources.pickA11y', { name: named })}
                accessibilityState={{ selected: starred, disabled: busy }}
                style={frame}
            >
                {leading}
                {name}
                <View {...DECORATIVE_ICON_A11Y} testID={`${testID}-star`}>
                    {starIcon}
                </View>
            </Pressable>
        );
    }

    const bodyLabel = [
        named,
        inheritedFrom ? t('publicationPage.includedWith', { country: inheritedFrom }) : null,
        subscribed ? t('publicationPage.subscribed') : null,
    ]
        .filter(Boolean)
        .join(', ');
    return (
        <View style={frame} testID={`${testID}-frame`}>
            {leading}
            <View style={styles.flex}>
                {onPress ? (
                    <>
                        <View style={[styles.body, pressed ? { opacity: PRESSED_OPACITY } : null]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            {name}
                        </View>
                        <TapPressable
                            testID={testID}
                            onPress={onPress}
                            unstable_pressDelay={PRESS_DELAY_MS}
                            onPressIn={() => setPressed(true)}
                            onPressOut={() => setPressed(false)}
                            accessibilityRole="button"
                            accessibilityLabel={bodyLabel}
                            accessibilityActions={accessibilityActions}
                            onAccessibilityAction={onAccessibilityAction}
                            style={StyleSheet.absoluteFill}
                        />
                    </>
                ) : (
                    // No page to open (the sheet's rows): the name is plain text for VoiceOver.
                    <View
                        style={styles.body}
                        accessible
                        accessibilityLabel={bodyLabel}
                        accessibilityActions={accessibilityActions}
                        onAccessibilityAction={onAccessibilityAction}
                        testID={testID}
                    >
                        {name}
                    </View>
                )}
            </View>
            {subscribed ? (
                <View testID={`${testID}-subscribed`} style={styles.badge}>
                    <MaterialIcons {...DECORATIVE_ICON_A11Y} name="card-membership" size={ICON} color={c.accent} />
                </View>
            ) : null}
            {onNotPreferred ? (
                <RowControl
                    testID={`${testID}-hide`}
                    label={t('publicationPage.notPreferA11y', { publisher: shown })}
                    hint={t('publicationPage.notPreferHint')}
                    selected={notPreferred}
                    busy={busy}
                    onPress={() => onNotPreferred(shown)}
                >
                    <MaterialCommunityIcons name={notPreferred ? 'eye-off' : 'eye-off-outline'} size={ICON} color={notPreferred ? c.negative : c.ink3} />
                </RowControl>
            ) : null}
            {onStar ? (
                <RowControl
                    testID={`${testID}-star`}
                    label={inheritedFrom ? t('publicationPage.includedWithA11y', { country: inheritedFrom }) : t('publicationPage.preferA11y', { publisher: shown })}
                    selected={lit}
                    busy={busy}
                    onPress={() => onStar(shown)}
                >
                    {starIcon}
                </RowControl>
            ) : null}
            {onRemove ? (
                <RowControl
                    testID={`${testID}-remove`}
                    label={removeLook === 'minus' ? t('nav.arrange.removeA11y', { name: controlName }) : t('you.fact.places.remove', { place: shown })}
                    selected={false}
                    busy={busy}
                    onPress={() => onRemove(shown)}
                >
                    {removeLook === 'minus' ? (
                        <MaterialIcons name="remove-circle" size={ICON} color={c.negative} />
                    ) : (
                        <MaterialIcons name="close" size={ICON} color={c.ink2} />
                    )}
                </RowControl>
            ) : null}
            {onAdd ? (
                <RowControl
                    testID={`${testID}-add`}
                    label={t('nav.arrange.addA11y', { name: controlName })}
                    selected={false}
                    busy={busy}
                    onPress={() => onAdd(shown)}
                >
                    <MaterialIcons name="add" size={STAR} color={c.ink} />
                </RowControl>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { minHeight: ROW, alignItems: 'center', justifyContent: 'space-between', gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
    flex: { flex: 1, alignSelf: 'stretch', justifyContent: 'center' },
    body: { paddingVertical: 12 },
    // 1.4 times the size: no script's marks are clipped.
    name: { flex: 1, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    // Over the country line, the name keeps its own height.
    fixed: { flex: 0 },
    country: { fontSize: 14, lineHeight: 20 },
    badge: { justifyContent: 'center', paddingHorizontal: 4 },
});
