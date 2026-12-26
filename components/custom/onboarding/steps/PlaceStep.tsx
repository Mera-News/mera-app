// "I live in ___" and "I also read news from ___": each answer becomes a tab. This draws the question and
// its list only; the tabs and their news under it belong to the flow.
import { getLocales } from 'expo-localization';
import countries from 'i18n-iso-countries';
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';

import type { PageId } from '@/components/custom/nav/page-registry';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { localizedCountryName, searchSourceCountries, type SourceCountryHit } from '@/components/custom/publication-preferences/country-search';
import { PlaceRow } from '@/components/custom/publication-preferences/SourceRow';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { foldedName, searchTowns } from '@/lib/explore/place-pages';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { toastManager } from '@/lib/toast-manager';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { useOnboardingDirection } from '../flow/direction';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import BlankSentence, { BLANK_TOKEN, SHEET_MAX_SCALE, splitSentence } from '../parts/BlankSentence';
import SuggestOverlay, { SuggestNote, SuggestRow, useAnchor } from '../parts/SuggestOverlay';

const TOWN_CAP = 5;
/** The server rejects a shorter place query. */
const MIN_TOWN_QUERY = 2;
/** A slow town search holds "No country found" back no longer than this. */
const NO_MATCH_MS = 1000;

/** The phone's region as a suggestion; null when it reports none or an unknown one. */
function phoneCountry(language: string): SourceCountryHit | null {
    const alpha2 = (getLocales()[0]?.regionCode ?? '').trim().toUpperCase();
    const alpha3 = alpha2 ? countries.alpha2ToAlpha3(alpha2) : undefined;
    return alpha3 ? { alpha2, alpha3, name: localizedCountryName(alpha3, language) } : null;
}

interface PlaceStepProps {
    readonly kind: 'live' | 'alsoRead';
    readonly tabs: SetupTabs;
    readonly counts: OnboardingCounts;
    readonly onDone: () => void;
    readonly newsSettled: boolean;
}

export default function PlaceStep({ kind, tabs, counts, onDone, newsSettled }: PlaceStepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const language = useAppLanguage();
    const live = kind === 'live';
    const prefix = live ? 'onboarding-country' : 'onboarding-also';
    const [typed, setTyped] = useState('');
    const [focused, setFocused] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [anchor, onQuestionLayout] = useAnchor();
    // A pick blurs the field itself; only a blur without one gives up the edit.
    const picking = useRef(false);
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);

    const hasTab = (code: string) => tabs.pages.some((p) => p.id === `country:${code}`);
    const home = live ? (picked ?? counts.country) : null;
    const town = home ? tabs.homeTown?.(home) : undefined;
    // A home taken off by its tabs' × empties the blank.
    const answered = home && (!tabs.loaded || hasTab(home) || town) ? home : null;
    const asking = !answered || editing;

    const query = typed.trim();
    const found = searchSourceCountries(query, language);
    const phone = live ? phoneCountry(language) : null;
    // The phone's region leads whenever it matches.
    const ranked = phone ? [...found.filter((h) => h.alpha2 === phone.alpha2), ...found.filter((h) => h.alpha2 !== phone.alpha2)] : found;
    // Typed, a country that already has a tab is shown too; at rest only the phone's, while it is new.
    const rows = query ? ranked : phone && phone.alpha2 !== answered ? [phone] : [];
    // Home takes a town while town tabs are off too: its country gets the tab. Question 2 would promise news.
    const townsOn = live || PLACE_TABS_ENABLED;
    const typedTown = useDebouncedValue(query, 300);
    const [search, setSearch] = useState<{ query: string; towns: ExplorePlace[] } | null>(null);
    useEffect(() => {
        if (!townsOn || !asking || typedTown.length < MIN_TOWN_QUERY) return undefined;
        let cancelled = false;
        void searchTowns(typedTown).then((towns) => {
            if (!cancelled) setSearch({ query: typedTown, towns });
        });
        return () => {
            cancelled = true;
        };
    }, [typedTown, asking, townsOn]);
    const answeredNow = search?.query === query;
    const named = foldedName(query);
    const namesOf = (place: ExplorePlace) => [place.city, place.normalized].map(foldedName);
    // Until the new answer lands, the last rows that still fit the words stay.
    const towns =
        query.length < MIN_TOWN_QUERY || !search
            ? []
            : (answeredNow ? search.towns : search.towns.filter((p) => namesOf(p).some((n) => n.startsWith(named)))).slice(0, TOWN_CAP);
    const searching = townsOn && asking && query.length >= MIN_TOWN_QUERY && !answeredNow;
    const [slow, setSlow] = useState('');
    useEffect(() => {
        if (!searching) return undefined;
        const id = setTimeout(() => setSlow(query), NO_MATCH_MS);
        return () => clearTimeout(id);
    }, [searching, query]);
    // Never "no country" while a town may still come, for a moment.
    const noMatch = !!query && found.length === 0 && !towns.length && (!searching || slow === query);
    const open = asking && focused && (rows.length > 0 || towns.length > 0 || noMatch);

    const close = () => {
        setFocused(false);
        Keyboard.dismiss();
    };
    // The edit is closed too, or Back would leave the page when no list is open.
    useCloseOnBack(open || editing, () => {
        close();
        if (editing) {
            setEditing(false);
            setTyped('');
        }
    });
    useContinue(!open && !searching && (live ? !!answered && !editing && newsSettled : true) ? { enabled: true, onPress: onDone } : null);

    const pick = async (hit: SourceCountryHit) => {
        picking.current = true;
        close();
        // Already there (the home itself, or for "also read" any tab): open it, write nothing. A home answered
        // with a town is not the same answer as the country alone.
        if (live ? hit.alpha2 === answered && !town && !tabs.homeTownName?.(hit.alpha2) : hasTab(hit.alpha2)) {
            tabs.open(`country:${hit.alpha2}`);
            setTyped('');
            setEditing(false);
            return;
        }
        if (!(await tabs.addCountry(hit.alpha2, { home: live }))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        }
        if (live) setPicked(hit.alpha2);
        setTyped('');
        setEditing(false);
    };

    const pickTown = async (place: ExplorePlace) => {
        picking.current = true;
        close();
        const id = explorePlaceId(place);
        // "Also read" saves even a town that has a tab: that it answers question 2 is what keeps it.
        if (live && id === town?.id) {
            tabs.open(id as PageId);
        } else if (!(await tabs.addCountry(place.countryCode, { home: live, town: place }))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        } else if (live) setPicked(place.countryCode);
        setTyped('');
        setEditing(false);
    };

    // A country named in full, in the app's language or English.
    const inFull = (hit: SourceCountryHit) =>
        [hit.name, ...(countries.getName(hit.alpha2, 'en', { select: 'all' }) ?? [])].some((n) => n.toLowerCase() === query.toLowerCase());
    const full = townsOn ? rows.find(inFull) : undefined;
    /** Return: a country or town named in full, else the first row. */
    const enter = () => {
        const exactTown = answeredNow ? search.towns.find((p) => namesOf(p).includes(named)) : undefined;
        if (full) void pick(full);
        else if (exactTown) void pickTown(exactTown);
        else if (rows[0]) void pick(rows[0]);
        else if (towns[0]) void pickTown(towns[0]);
    };
    // A Return ahead of the town search waits for its answer: a town named in full beats a country that only
    // starts that way.
    const [held, setHeld] = useState<string | null>(null);
    useEffect(() => {
        // A slow or dead search does not hold a country back for good.
        if (held === null || held !== query || (searching && (slow !== query || !rows.length))) return;
        setHeld(null);
        enter();
    });

    const template = live ? t('onboarding.v2.country.sentence') : t('onboarding.v2.alsoRead.sentence');

    if (!asking && answered) {
        const name = town?.place.city ?? tabs.homeTownName?.(answered) ?? countryInSentence(answered, language);
        const statement = template.replace(BLANK_TOKEN, name);
        const { before, after } = splitSentence(template);
        const words = [styles.statement, { color: colors.ink }, dir.text];
        return (
            <View testID="onboarding-country-answered">
                <Pressable
                    onPress={() => setEditing(true)}
                    accessibilityRole="button"
                    accessibilityLabel={statement}
                    style={styles.statementFrame}
                    testID="onboarding-country-statement"
                >
                    {before ? <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={words}>{before}</Text> : null}
                    <View style={[styles.blank, { borderBottomColor: colors.ink3 }]} testID="onboarding-country-answer">
                        <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={words}>{name}</Text>
                    </View>
                    {after ? <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={words}>{after}</Text> : null}
                </Pressable>
            </View>
        );
    }

    return (
        <>
            <Animated.View entering={appearIn()} exiting={appearOut()} onLayout={onQuestionLayout} testID={`${prefix}-question`}>
                <BlankSentence
                    template={template}
                    value={typed}
                    onChangeText={(text) => {
                        setHeld(null);
                        setTyped(text);
                        setFocused(true);
                    }}
                    fieldLabel={live ? t('onboarding.v2.country.townField') : t('onboarding.v2.country.field')}
                    autoCapitalize="words"
                    autoFocus={editing}
                    returnKeyType="done"
                    onSubmitEditing={() => {
                        if (!query) return;
                        // The list is closed: show it again, never pick a row the reader cannot see.
                        if (!focused) {
                            setFocused(true);
                            field.current?.focus();
                            return;
                        }
                        if (!searching || full) return enter();
                        // The blur that follows must not drop the words.
                        picking.current = true;
                        setHeld(query);
                    }}
                    onFocus={() => {
                        setHeld(null);
                        picking.current = false;
                        setFocused(true);
                    }}
                    onBlur={() => {
                        setFocused(false);
                        if (editing && !picking.current) {
                            setEditing(false);
                            setTyped('');
                        }
                    }}
                    inputRef={field}
                    testID={`${prefix}-field`}
                />
            </Animated.View>
            {open ? (
                <SuggestOverlay anchor={anchor} testID={`${prefix}-list`}>
                    {noMatch ? <SuggestNote>{live ? t('onboarding.v2.country.townNoMatch') : t('onboarding.v2.country.noMatch')}</SuggestNote> : null}
                    {rows.map((hit, index) => (
                        <SuggestRow
                            key={hit.alpha2}
                            flagAlpha2={hit.alpha2}
                            label={hit.name}
                            onPress={() => void pick(hit)}
                            testID={live ? `${prefix}-${hit.alpha2}` : `${prefix}-${index}`}
                        >
                            {hit.name}
                        </SuggestRow>
                    ))}
                    {towns.map((place, i) => (
                        <View key={explorePlaceId(place)} style={styles.town}>
                            <PlaceRow town={place} maxScale={SHEET_MAX_SCALE} onPress={() => void pickTown(place)} testID={`${prefix}-town-${i}`} />
                        </View>
                    ))}
                </SuggestOverlay>
            ) : null}
        </>
    );
}

const styles = StyleSheet.create({
    town: { paddingHorizontal: 12 },
    // The question's own layout (BlankSentence), so the answer stays where it was typed.
    statementFrame: { gap: 8, minHeight: 44 },
    blank: { borderBottomWidth: 2, paddingVertical: 2 },
    statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
