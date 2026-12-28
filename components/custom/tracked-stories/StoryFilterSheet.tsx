// A followed story's filter: one country, one language and one publication at most, from the articles on this phone.
// The page behind changes with each tap; the button or a swipe only closes the sheet. The choice is not
// stored and not sent, and no country, language or publication goes into a testID.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import ExploreSearchBar from '@/components/custom/explore/ExploreSearchBar';
import { localizedCountryName, searchSourceCountries } from '@/components/custom/publication-preferences/country-search';
import TallSheet, { SheetButton } from '@/components/custom/sheets/TallSheet';
import { SourceFlag } from '@/components/custom/SourceFlag';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { usePublicationName } from '@/components/custom/original-view/OriginalView';
import { useDisplayPublication, usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';
import { getLanguageName, getNativeLanguageName } from '@/lib/translation-service';
import type { FilterOption, TimelineFilter } from './merge-timeline';

/** Rows per list with nothing typed. */
const TOP = 5;
/** shortcut: a search lists its first 50 matches per list, most articles first. Page them if a story ever needs more. */
const FOUND = 50;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function useCountryName() {
    const { t, i18n } = useTranslation();
    return (code: string) =>
        code === 'GLOBAL' ? t('articleDetail.sourceCountryGlobal') : localizedCountryName(code, i18n.language, true);
}

const languageName = (code: string, appLanguage: string) => getLocalizedLanguageName(code, appLanguage) ?? code.toUpperCase();

/** What is chosen, for the line under the title: "Israel, Hebrew, Srugim". */
export function useFilterNames({ country, language, publication }: TimelineFilter): string {
    const { i18n } = useTranslation();
    const countryName = useCountryName();
    const publicationName = usePublicationName(publication?.trim() ?? '');
    return [country && countryName(country), language && languageName(language, i18n.language), publicationName].filter(Boolean).join(', ');
}

export default function StoryFilterSheet({
    visible,
    onClose,
    filter,
    countries,
    languages,
    publications,
    count,
    onChange,
    onClear,
}: {
    visible: boolean;
    onClose: () => void;
    filter: TimelineFilter;
    countries: FilterOption[];
    languages: FilterOption[];
    publications: FilterOption[];
    /** The cards the page shows now. */
    count: number;
    onChange: (next: TimelineFilter) => void;
    onClear: () => void;
}) {
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const countryName = useCountryName();
    const displayNames = usePublicationDisplayStore((s) => s.names);
    const [typed, setTyped] = useState('');
    const query = plain(typed.trim());
    // A publication is also found by the name on screen, so rows not drawn yet need theirs too.
    useEffect(() => {
        if (query) for (const o of publications) usePublicationDisplayStore.getState().request(o.value.trim());
    }, [query, publications]);

    const listed = (options: FilterOption[], chosen: string | null, matches: (o: FilterOption) => boolean) =>
        query
            ? options.filter(matches).slice(0, FOUND)
            : // A choice found by search stays in reach once the search is gone.
              options.filter((o, i) => i < TOP || o.value === chosen);
    const found = new Set(query ? searchSourceCountries(typed, i18n.language, Infinity).map((h) => h.alpha3) : []);
    const countryRows = listed(countries, filter.country, (o) => found.has(o.value) || plain(countryName(o.value)).includes(query));
    // Found by its name in the app's language, in English and in its own.
    const languageRows = listed(languages, filter.language, (o) =>
        [languageName(o.value, i18n.language), getLanguageName(o.value), getNativeLanguageName(o.value)].some((name) => name && plain(name).includes(query)),
    );
    const publicationRows = listed(publications, filter.publication, (o) =>
        [o.value, displayNames[o.value.trim()] ?? ''].some((name) => plain(name).includes(query)),
    );

    const heading = (text: string) => (
        <Text accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.content} style={[styles.heading, { color: colors.ink3 }]}>
            {text}
        </Text>
    );
    const none = (text: string) => (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE.content} style={[styles.none, { color: colors.ink3 }]}>
            {text}
        </Text>
    );

    return (
        <TallSheet
            visible={visible}
            onClose={onClose}
            onClosed={() => setTyped('')}
            testID="story-filter"
            footer={
                <>
                    <View style={styles.clear}>
                        <SheetButton
                            kind="ghost"
                            label={t('trackedStories.filter.clear')}
                            onPress={() => {
                                setTyped('');
                                onClear();
                            }}
                            testID="story-filter-clear"
                        />
                    </View>
                    <View style={styles.show}>
                        <SheetButton kind="fill" label={t('trackedStories.filter.show', { count })} onPress={onClose} testID="story-filter-show" />
                    </View>
                </>
            }
        >
            <View style={styles.search}>
                <ExploreSearchBar query={typed} onChangeQuery={setTyped} placeholder={t('trackedStories.filter.search')} testID="story-filter-search" />
            </View>
            {heading(t('trackedStories.filter.countries'))}
            {countryRows.map((o, i) => (
                <OptionRow
                    key={o.value}
                    name={countryName(o.value)}
                    option={o}
                    chosen={o.value === filter.country}
                    onPress={() => onChange({ ...filter, country: o.value === filter.country ? null : o.value })}
                    testID={`story-filter-country-${i}`}
                />
            ))}
            {countryRows.length === 0 ? none(t('trackedStories.filter.noCountries')) : null}
            {/* No line for "none found": an older article may name no language, and a search is rarely for one. */}
            {languageRows.length > 0 ? heading(t('library.stats.languages')) : null}
            {languageRows.map((o, i) => (
                <OptionRow
                    key={o.value}
                    name={languageName(o.value, i18n.language)}
                    option={o}
                    chosen={o.value === filter.language}
                    onPress={() => onChange({ ...filter, language: o.value === filter.language ? null : o.value })}
                    testID={`story-filter-language-${i}`}
                />
            ))}
            {heading(t('explore.sides.publications'))}
            {publicationRows.map((o, i) => (
                <PublicationRow
                    key={o.value}
                    option={o}
                    chosen={o.value === filter.publication}
                    onPress={() => onChange({ ...filter, publication: o.value === filter.publication ? null : o.value })}
                    testID={`story-filter-publication-${i}`}
                />
            ))}
            {publicationRows.length === 0 ? none(t('trackedStories.filter.noPublications')) : null}
        </TallSheet>
    );
}

interface RowProps {
    option: FilterOption;
    chosen: boolean;
    onPress: () => void;
    testID: string;
}

function PublicationRow(props: RowProps) {
    return <OptionRow {...props} name={useDisplayPublication(props.option.value.trim())} />;
}

function OptionRow({ name, option, chosen, onPress, testID }: RowProps & { name: string }) {
    const { t } = useTranslation();
    const colors = useColors();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={`${name}, ${t('trackedStories.articlesCount', { count: option.count })}`}
            style={styles.row}
            testID={testID}
        >
            <View style={styles.tick}>
                {chosen ? <MaterialIcons {...DECORATIVE_ICON_A11Y} name="check" size={16} color={colors.accentMark} /> : null}
            </View>
            {option.countryCode === undefined ? null : <SourceFlag countryCode={option.countryCode} size="lg" />}
            <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content} style={[styles.name, { color: colors.ink }]}>
                {name}
            </Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE.content} style={[styles.count, { color: colors.ink3 }]}>
                {option.count}
            </Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    search: { flexDirection: 'row' },
    heading: { fontSize: 13, lineHeight: 18, fontWeight: '600', paddingTop: 14, paddingBottom: 4 },
    row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
    tick: { width: 16 },
    name: { flex: 1, fontSize: 15, lineHeight: 21 },
    count: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
    // Level with the rows' flags.
    none: { fontSize: 15, lineHeight: 21, paddingVertical: 12, paddingStart: 26 },
    clear: { flex: 1, flexDirection: 'row' },
    show: { flex: 2, flexDirection: 'row' },
});
