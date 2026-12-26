// The place question, asked twice. "Show me news from ___" (setup's first page): the answer becomes a tab,
// drawn with its news by the flow. "I live in ___" (the facts page, Mera AI on): the answer is the home fact.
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
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { foldedName, searchTownsResult } from '@/lib/explore/place-pages';
import { homeStatement } from '@/lib/home-statement';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { toastManager } from '@/lib/toast-manager';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { homeTownOf, type HomeTown } from '@/lib/subscription/ensure-country-fact';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { useOnboardingDirection } from '../flow/direction';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import { useOnReconnect } from '../flow/use-on-reconnect';
import BlankSentence, { BLANK_TOKEN, SHEET_MAX_SCALE, splitSentence } from '../parts/BlankSentence';
import SuggestOverlay, { SuggestNote, SuggestRow, useAnchor } from '../parts/SuggestOverlay';

const TOWN_CAP = 5;
/** The server rejects a shorter place query. */
const MIN_TOWN_QUERY = 2;
/** A town search still out after this counts as failed. */
const TOWN_WAIT_MS = 4000;

/** The phone's region as a suggestion; null when it reports none or an unknown one. */
function phoneCountry(language: string): SourceCountryHit | null {
    const alpha2 = (getLocales()[0]?.regionCode ?? '').trim().toUpperCase();
    const alpha3 = alpha2 ? countries.alpha2ToAlpha3(alpha2) : undefined;
    return alpha3 ? { alpha2, alpha3, name: localizedCountryName(alpha3, language) } : null;
}

type PlaceStepProps =
    | {
          readonly kind: 'live';
          readonly tabs: SetupTabs;
          readonly counts: OnboardingCounts;
          readonly onDone: () => void;
          readonly newsSettled: boolean;
      }
    | {
          readonly kind: 'home';
          /** Question 1's answer, offered first. */
          readonly country: string | null;
          readonly town: HomeTown | null;
          readonly onPick: (statement: string) => void;
          readonly onSkip: () => void;
      };

export default function PlaceStep(props: PlaceStepProps) {
    const { t } = useTranslation();
    // shortcut: newsSentence is not in en.json yet; drop the cast once the translator adds it.
    const tAny = t as unknown as (key: string, options?: { defaultValue: string }) => string;
    const colors = useColors();
    const dir = useOnboardingDirection();
    const language = useAppLanguage();
    const live = props.kind === 'live';
    const prefix = live ? 'onboarding-country' : 'onboarding-home';
    const tabs = props.kind === 'live' ? props.tabs : null;
    const [typed, setTyped] = useState('');
    const [focused, setFocused] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [anchor, onQuestionLayout] = useAnchor();
    // A pick blurs the field itself; only a blur without one gives up the edit.
    const picking = useRef(false);
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);

    const hasTab = (code: string) => !!tabs?.pages.some((p) => p.id === `country:${code}`);
    const home = props.kind === 'live' ? (picked ?? props.counts.country) : null;
    const town = home ? tabs?.homeTown?.(home) : undefined;
    // A home taken off by its tabs' × empties the blank.
    const answered = home && (!tabs?.loaded || hasTab(home) || town) ? home : null;
    const asking = !answered || editing;

    const query = typed.trim();
    const found = searchSourceCountries(query, language);
    const offeredCountry = props.kind === 'home' && props.country ? countries.alpha2ToAlpha3(props.country) : undefined;
    // Question 1's country leads the home question, else the phone's region.
    const lead =
        props.kind === 'home' && offeredCountry
            ? { alpha2: props.country as string, alpha3: offeredCountry, name: localizedCountryName(offeredCountry, language) }
            : phoneCountry(language);
    const offeredTown = props.kind === 'home' && !query ? props.town : null;
    const ranked = lead ? [...found.filter((h) => h.alpha2 === lead.alpha2), ...found.filter((h) => h.alpha2 !== lead.alpha2)] : found;
    // Typed, a country that already has a tab is shown too; at rest only the leading one, while it is new.
    const rows = query ? ranked : !offeredTown && lead && lead.alpha2 !== answered ? [lead] : [];
    const typedTown = useDebouncedValue(query, 300);
    // Null towns: the search failed or never answered.
    const [search, setSearch] = useState<{ query: string; towns: ExplorePlace[] | null } | null>(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!asking || typedTown.length < MIN_TOWN_QUERY) return undefined;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const limit = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), TOWN_WAIT_MS)));
        void Promise.race([searchTownsResult(typedTown), limit]).then((towns) => {
            clearTimeout(timer);
            if (!cancelled) setSearch({ query: typedTown, towns });
        });
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [typedTown, asking, attempt]);
    const answeredNow = search?.query === query;
    const failed = answeredNow && search.towns === null;
    const retry = () => {
        setSearch(null);
        setAttempt((n) => n + 1);
    };
    useOnReconnect(failed, retry);
    const named = foldedName(query);
    const namesOf = (place: ExplorePlace) => [place.city, place.normalized].map(foldedName);
    // Until the new answer lands, the last rows that still fit the words stay.
    const towns =
        query.length < MIN_TOWN_QUERY || !search?.towns
            ? []
            : (answeredNow ? search.towns : search.towns.filter((p) => namesOf(p).some((n) => n.startsWith(named)))).slice(0, TOWN_CAP);
    const searching = asking && query.length >= MIN_TOWN_QUERY && !answeredNow;
    // "Not found" only after a real empty answer.
    const noMatch = !!query && found.length === 0 && !towns.length && (query.length < MIN_TOWN_QUERY || (answeredNow && !failed));
    // The home question shows its offer before the field is touched.
    const open = asking && (focused || (!live && !query)) && (rows.length > 0 || towns.length > 0 || !!offeredTown || noMatch);
    // A Return waiting for the town search.
    const [held, setHeld] = useState<string | null>(null);

    const close = () => {
        setFocused(false);
        Keyboard.dismiss();
    };
    // The edit is closed too, or Back would leave the page when no list is open.
    useCloseOnBack((open && focused) || editing, () => {
        close();
        if (editing) {
            setEditing(false);
            setTyped('');
        }
    });
    useContinue(
        props.kind === 'home'
            ? { enabled: true, onPress: props.onSkip, onSkip: props.onSkip }
            : !open && !searching && !!answered && !editing && props.newsSettled
              ? { enabled: true, onPress: props.onDone }
              : null,
    );

    const pick = async (hit: SourceCountryHit) => {
        picking.current = true;
        close();
        if (props.kind === 'home') {
            setTyped('');
            props.onPick(homeStatement(hit.alpha3));
            return;
        }
        // Already the answer: open its tab, write nothing. An answer with a town is not the same as the country alone.
        if (hit.alpha2 === answered && !town && !props.tabs.homeTownName?.(hit.alpha2)) {
            props.tabs.open(`country:${hit.alpha2}`);
            setTyped('');
            setEditing(false);
            return;
        }
        if (!(await props.tabs.addCountry(hit.alpha2))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        }
        setPicked(hit.alpha2);
        setTyped('');
        setEditing(false);
    };

    const pickTown = async (place: ExplorePlace) => {
        picking.current = true;
        close();
        if (props.kind === 'home') {
            setTyped('');
            props.onPick(homeTownOf(place).statement);
            return;
        }
        const id = explorePlaceId(place);
        if (id === town?.id) {
            props.tabs.open(id as PageId);
        } else if (!(await props.tabs.addCountry(place.countryCode, { town: place }))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        } else setPicked(place.countryCode);
        setTyped('');
        setEditing(false);
    };

    // A country named in full, in the app's language or English.
    const inFull = (hit: SourceCountryHit) =>
        [hit.name, ...(countries.getName(hit.alpha2, 'en', { select: 'all' }) ?? [])].some((n) => n.toLowerCase() === query.toLowerCase());
    const full = query ? rows.find(inFull) : undefined;
    /** Return picks only what was named in full: the country, or the one town of that name. */
    const enter = (): boolean => {
        const exact = answeredNow ? (search.towns ?? []).filter((p) => namesOf(p).includes(named)) : [];
        if (full) void pick(full);
        else if (exact.length === 1) void pickTown(exact[0]);
        else return false;
        return true;
    };
    useEffect(() => {
        if (held === null || held !== query || searching) return;
        setHeld(null);
        if (enter()) return;
        // Nothing named: the list stays for the reader to choose.
        picking.current = false;
        setFocused(true);
        field.current?.focus();
    });

    const template =
        props.kind === 'home' ? t('onboarding.v2.country.sentence') : tAny('onboarding.v2.country.newsSentence', { defaultValue: 'Show me news from {blank}' });

    if (!asking && answered) {
        const name = town?.place.city ?? tabs?.homeTownName?.(answered) ?? countryInSentence(answered, language);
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
                    fieldLabel={t('onboarding.v2.country.townField')}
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
                        if (!searching && !failed) return void enter();
                        if (full) return void pick(full);
                        if (failed) retry();
                        // The blur that follows must not drop the words.
                        picking.current = true;
                        setHeld(query);
                    }}
                    // The round check is unfilled while a Return waits.
                    ready={held === null}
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
                    {noMatch ? <SuggestNote>{t('onboarding.v2.country.townNoMatch')}</SuggestNote> : null}
                    {offeredTown && props.kind === 'home' ? (
                        <View style={styles.town}>
                            <PlaceRow
                                town={{ countryCode: offeredTown.countryCode, region: null, city: offeredTown.city }}
                                maxScale={SHEET_MAX_SCALE}
                                onPress={() => props.onPick(offeredTown.statement)}
                                testID={`${prefix}-offer`}
                            />
                        </View>
                    ) : null}
                    {rows.map((hit) => (
                        <SuggestRow
                            key={hit.alpha2}
                            flagAlpha2={hit.alpha2}
                            label={hit.name}
                            onPress={() => void pick(hit)}
                            testID={`${prefix}-${hit.alpha2}`}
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
