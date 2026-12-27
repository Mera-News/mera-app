// "Where do you want news from?" (setup's first page): the answer becomes a tab, drawn with its news by the flow.
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';

import type { PageId } from '@/components/custom/nav/page-registry';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import type { SourceCountryHit } from '@/components/custom/publication-preferences/country-search';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { toastManager } from '@/lib/toast-manager';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { useOnboardingDirection } from '../flow/direction';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import { usePlaceMatches } from '../flow/use-place-matches';
import BlankSentence, { BLANK_TOKEN, SentenceHint, SHEET_MAX_SCALE, splitSentence } from '../parts/BlankSentence';
import { PlaceMatchList } from '../parts/MatchLists';
import { useAnchor } from '../parts/SuggestOverlay';

interface PlaceStepProps {
    readonly tabs: SetupTabs;
    readonly counts: OnboardingCounts;
    readonly onDone: () => void;
    readonly newsSettled: boolean;
}

export default function PlaceStep({ tabs, counts, onDone, newsSettled }: PlaceStepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const language = useAppLanguage();
    const [typed, setTyped] = useState('');
    const [focused, setFocused] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [anchor, onQuestionLayout] = useAnchor();
    // A pick blurs the field itself; only a blur without one gives up the edit.
    const picking = useRef(false);
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);

    const hasTab = (code: string) => tabs.pages.some((p) => p.id === `country:${code}`);
    const home = picked ?? counts.country;
    const town = home ? tabs.homeTown?.(home) : undefined;
    // A home taken off by its tabs' × empties the blank.
    const answered = home && (!tabs.loaded || hasTab(home) || town) ? home : null;
    const asking = !answered || editing;

    const { query, lead, countries, towns, searching, failed, noMatch, retry, named } = usePlaceMatches(typed, asking);
    // Typed, a country that already has a tab is shown too; at rest only the leading one, while it is new.
    const rows = query ? countries : lead && lead.alpha2 !== answered ? [lead] : [];
    const open = asking && focused && (rows.length > 0 || towns.length > 0 || noMatch);
    // A Return waiting for the town search.
    const [held, setHeld] = useState<string | null>(null);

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
    useContinue(!open && !searching && !!answered && !editing && newsSettled ? { enabled: true, onPress: onDone } : null);

    const pick = async (hit: SourceCountryHit) => {
        picking.current = true;
        close();
        // Already the answer: open its tab, write nothing. An answer with a town is not the same as the country alone.
        if (hit.alpha2 === answered && !town && !tabs.homeTownName?.(hit.alpha2)) {
            tabs.open(`country:${hit.alpha2}`);
            setTyped('');
            setEditing(false);
            return;
        }
        if (!(await tabs.addCountry(hit.alpha2))) {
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
        const id = explorePlaceId(place);
        if (id === town?.id) {
            tabs.open(id as PageId);
        } else if (!(await tabs.addCountry(place.countryCode, { town: place }))) {
            toastManager.showError(t('onboarding.v2.country.saveFailed'), '');
            return;
        } else setPicked(place.countryCode);
        setTyped('');
        setEditing(false);
    };

    /** Return picks only what was named in full: the country, or the one town of that name. */
    const enter = (): boolean => {
        const hit = named();
        if (!hit) return false;
        void ('alpha2' in hit ? pick(hit) : pickTown(hit));
        return true;
    };
    function submit() {
        if (!query) return;
        // The list is closed: show it again, never pick a row the reader cannot see.
        if (!focused) {
            setFocused(true);
            field.current?.focus();
            return;
        }
        if (!searching && !failed) return void enter();
        // Still searching: a country named in full does not wait for the towns.
        if (enter()) return;
        if (failed) retry();
        // The blur that follows must not drop the words.
        picking.current = true;
        setHeld(query);
    }
    useEffect(() => {
        if (held === null || held !== query || searching) return;
        setHeld(null);
        if (enter()) return;
        // Nothing named: the list stays for the reader to choose.
        picking.current = false;
        setFocused(true);
        field.current?.focus();
    });

    const template = t('onboarding.v2.country.newsSentence');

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
                    <SentenceHint>{t('onboarding.v2.country.newsHint')}</SentenceHint>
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
            <Animated.View entering={appearIn()} exiting={appearOut()} onLayout={onQuestionLayout} testID="onboarding-country-question">
                <BlankSentence
                    template={template}
                    sub={t('onboarding.v2.country.newsHint')}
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
                    onSubmitEditing={submit}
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
                    testID="onboarding-country-field"
                />
            </Animated.View>
            {open ? (
                <PlaceMatchList
                    anchor={anchor}
                    countries={rows}
                    towns={towns}
                    noMatch={noMatch}
                    onCountry={(hit) => void pick(hit)}
                    onTown={(place) => void pickTown(place)}
                    testID="onboarding-country"
                />
            ) : null}
        </>
    );
}

const styles = StyleSheet.create({
    // The question's own layout (BlankSentence), so the answer stays where it was typed.
    statementFrame: { gap: 8, minHeight: 44 },
    blank: { borderBottomWidth: 2, paddingVertical: 2 },
    statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
