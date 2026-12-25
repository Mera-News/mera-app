// "I live in ___" and "I also read news from ___": each answer becomes a tab. This draws the question and
// its list only; the tabs and their news under it belong to the flow.
import { getLocales } from 'expo-localization';
import countries from 'i18n-iso-countries';
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';

import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { APPEAR } from '@/components/ui/appear/tokens';
import { localizedCountryName, searchSourceCountries, type SourceCountryHit } from '@/components/custom/publication-preferences/country-search';
import { toastManager } from '@/lib/toast-manager';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { useOnboardingDirection } from '../flow/direction';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import BlankSentence, { BLANK_TOKEN, SHEET_MAX_SCALE } from '../parts/BlankSentence';
import SuggestOverlay, { SuggestNote, SuggestRow, useAnchor } from '../parts/SuggestOverlay';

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

    const hasTab = (code: string) => tabs.pages.some((p) => p.id === `country:${code}`);
    const home = live ? (picked ?? counts.country) : null;
    // A home taken off by its tab's × empties the blank.
    const answered = home && (!tabs.loaded || hasTab(home)) ? home : null;
    const asking = !answered || editing;

    // Arriving unanswered, the field takes focus once the page has faded in.
    const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
    const arrivedUnanswered = useRef(live && !counts.country);
    useEffect(() => {
        if (!arrivedUnanswered.current) return undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const frame = requestAnimationFrame(() => {
            timer = setTimeout(() => inputRef.current?.focus(), APPEAR.in);
        });
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
        };
    }, []);

    const query = typed.trim();
    const found = searchSourceCountries(query, language);
    const phone = live ? phoneCountry(language) : null;
    // The phone's region leads whenever it matches.
    const ranked = phone ? [...found.filter((h) => h.alpha2 === phone.alpha2), ...found.filter((h) => h.alpha2 !== phone.alpha2)] : found;
    const rows = (query ? ranked : phone ? [phone] : []).filter((h) => (live ? h.alpha2 !== answered : !hasTab(h.alpha2)));
    const noMatch = !!query && found.length === 0;
    const open = asking && focused && (rows.length > 0 || noMatch);

    const close = () => {
        setFocused(false);
        Keyboard.dismiss();
    };
    useCloseOnBack(open, close);
    useContinue(!open && (live ? !!answered && !editing && newsSettled : true) ? { enabled: true, onPress: onDone } : null);

    const pick = async (hit: SourceCountryHit) => {
        picking.current = true;
        close();
        if (!(await tabs.addCountry(hit.alpha2, { home: live }))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        }
        if (live) setPicked(hit.alpha2);
        setTyped('');
        setEditing(false);
    };

    const template = live ? t('onboarding.v2.country.sentence') : t('onboarding.v2.alsoRead.sentence');

    if (!asking && answered) {
        const statement = template.replace(BLANK_TOKEN, countryInSentence(answered, language));
        return (
            <View style={[styles.answered, { flexDirection: dir.row }]} testID="onboarding-country-answered">
                <Pressable
                    onPress={() => setEditing(true)}
                    accessibilityRole="button"
                    accessibilityLabel={statement}
                    style={styles.statementFrame}
                    testID="onboarding-country-statement"
                >
                    <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.statement, { color: colors.ink }, dir.text]}>
                        {statement}
                    </Text>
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
                        setTyped(text);
                        setFocused(true);
                    }}
                    fieldLabel={t('onboarding.v2.country.field')}
                    autoCapitalize="words"
                    autoFocus={editing}
                    returnKeyType="done"
                    onSubmitEditing={() => query && rows[0] && void pick(rows[0])}
                    onFocus={() => {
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
                    inputRef={inputRef}
                    testID={`${prefix}-field`}
                />
            </Animated.View>
            {open ? (
                <SuggestOverlay anchor={anchor} testID={`${prefix}-list`}>
                    {noMatch ? <SuggestNote>{t('onboarding.v2.country.noMatch')}</SuggestNote> : null}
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
                </SuggestOverlay>
            ) : null}
        </>
    );
}

const styles = StyleSheet.create({
    answered: { alignItems: 'flex-end' },
    statementFrame: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
    statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
