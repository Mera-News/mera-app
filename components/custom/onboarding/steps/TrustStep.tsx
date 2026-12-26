// "Publications I read ___": names of the home country's publications pass through the empty blank, a tap
// lists them, and typing finds any publication Mera News reads. A pick becomes a tab. Nothing typed is stored or logged.
import { getLocales } from 'expo-localization';
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';

import { alpha3ToAlpha2 } from '@/components/custom/locations/location-display';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import type { OnboardingCounts } from '../flow/onboarding-step';
import type { SetupTabs } from '../flow/setup-tabs';
import { useOutlets, type Outlet } from '../flow/use-outlets';
import BlankSentence, { SHEET_MAX_SCALE } from '../parts/BlankSentence';
import CyclingHint from '../parts/CyclingHint';
import SuggestOverlay, { SuggestNote, SuggestRow, useAnchor } from '../parts/SuggestOverlay';

/** The server rejects a shorter query. */
const MIN_SERVER_QUERY = 2;
const PAUSE_MS = 300;
const ROWS = 20;

interface TrustStepProps {
    readonly tabs: SetupTabs;
    readonly counts: OnboardingCounts;
    readonly onDone: () => void;
}

function Name({ name, query }: { name: string; query: string }) {
    const shown = useDisplayPublication(name) || name;
    const at = shown.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) return <>{shown}</>;
    return (
        <>
            {shown.slice(0, at)}
            <Text style={styles.match}>{shown.slice(at, at + query.length)}</Text>
            {shown.slice(at + query.length)}
        </>
    );
}

export default function TrustStep({ tabs, counts, onDone }: TrustStepProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const country = counts.country ?? tabs.pages.find((p) => p.kind === 'country')?.id.slice('country:'.length) ?? '';
    // With no country picked the list is the phone's region's, to browse: nothing is saved for it.
    const listed = country || (getLocales()[0]?.regionCode ?? '');
    const { outlets, all, loading, failed: listFailed, retry: retryList } = useOutlets(listed);
    const [typed, setTyped] = useState('');
    const [focused, setFocused] = useState(false);
    const [anchor, onQuestionLayout] = useAnchor();
    const [attempt, setAttempt] = useState(0);
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);
    // The newest search only: the query it answers, and its hits (null when it failed).
    const [answer, setAnswer] = useState<{ query: string; hits: Outlet[] | null } | null>(null);
    const query = typed.trim();

    useEffect(() => {
        if (query.length < MIN_SERVER_QUERY) return undefined;
        let current = true;
        const timer = setTimeout(() => {
            SourceService.searchPublishers({ query, first: ROWS })
                .then((res) => {
                    if (current) setAnswer({ query, hits: res.publishers.map((h) => ({ id: h._id, name: h.name, countryCode: h.country_code })) });
                })
                .catch(() => {
                    // No error text: it could carry what was typed.
                    logger.warn('[onboarding] publication search failed');
                    if (current) setAnswer({ query, hits: null });
                });
        }, PAUSE_MS);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    }, [query, attempt]);

    const hasTab = (o: Outlet) => tabs.pages.some((p) => p.id === `pub:${o.id}`);
    const current = answer && answer.query === query ? answer : null;
    const lower = query.toLowerCase();
    const local = query ? all.filter((o) => o.name.toLowerCase().includes(lower)) : [];
    const known = new Set(local.flatMap((o) => [o.id, normalizePrefName(o.name)]));
    const found = [...local, ...(current?.hits ?? []).filter((o) => !known.has(o.id) && !known.has(normalizePrefName(o.name)))];
    // Nothing typed: the passing names first and in their order, then the rest of the country's list.
    const shownIds = new Set(outlets.map((o) => o.id));
    const browse = [...outlets, ...all.filter((o) => !shownIds.has(o.id))].filter((o) => !hasTab(o));
    const rows = (query ? found : browse).slice(0, ROWS);
    const server = query.length >= MIN_SERVER_QUERY;
    const searching = server && !current;
    const searchFailed = current?.hits === null;
    // With nothing typed it is the country's own list that may have failed.
    const failed = query ? searchFailed : listFailed;
    const none = !!current?.hits && rows.length === 0 && current.hits.length === 0;
    const waiting = query ? searching : !!listed && loading;
    const open = focused && (rows.length > 0 || waiting || failed || none);
    const names = (country ? outlets : []).filter((o) => !hasTab(o)).map((o) => o.name);

    const close = () => {
        setFocused(false);
        Keyboard.dismiss();
    };
    useCloseOnBack(open, close);
    useContinue(open ? null : { enabled: true, onPress: onDone });

    const pick = (o: Outlet) => {
        close();
        setTyped('');
        if (hasTab(o)) {
            tabs.open(`pub:${o.id}`);
            return;
        }
        void tabs.addPublication({ publisherId: o.id, rawName: o.name, countryCode: o.countryCode });
    };

    return (
        <>
            <Animated.View entering={appearIn()} exiting={appearOut()} onLayout={onQuestionLayout} testID="onboarding-trust-question">
                <BlankSentence
                    template={t('onboarding.v2.sources.sentence')}
                    value={typed}
                    onChangeText={(text) => {
                        setTyped(text);
                        setFocused(true);
                    }}
                    fieldLabel={t('onboarding.v2.sources.field')}
                    hintNode={!focused && !typed && names.length ? <CyclingHint names={names} /> : undefined}
                    autoCapitalize="words"
                    returnKeyType="done"
                    onSubmitEditing={() => {
                        // The list is closed: show it again, never pick a row the reader cannot see.
                        if (!focused) {
                            setFocused(true);
                            field.current?.focus();
                        } else if (!query) close();
                        else if (rows[0]) pick(rows[0]);
                    }}
                    inputRef={field}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    testID="onboarding-trust-field"
                />
            </Animated.View>
            {open ? (
                <SuggestOverlay anchor={anchor} testID="onboarding-trust-list">
                    {waiting ? <SuggestNote>{t('subscriptions.searchInFlight')}</SuggestNote> : null}
                    {failed ? (
                        <>
                            <SuggestNote>{t('subscriptions.searchError')}</SuggestNote>
                            <Pressable
                                onPress={() => {
                                    if (!query) return retryList();
                                    setAnswer(null);
                                    setAttempt((n) => n + 1);
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={t('auth.tryAgain')}
                                style={styles.retry}
                                testID="onboarding-trust-retry"
                            >
                                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.retryText, { color: colors.accentText }]}>
                                    {t('auth.tryAgain')}
                                </Text>
                            </Pressable>
                        </>
                    ) : null}
                    {none ? <SuggestNote>{t('subscriptions.searchNoResults')}</SuggestNote> : null}
                    {rows.map((o, index) => (
                        <SuggestRow
                            key={o.id}
                            flagAlpha2={alpha3ToAlpha2(o.countryCode) ?? ''}
                            label={t('onboarding.v2.sources.pickA11y', { name: o.name })}
                            onPress={() => pick(o)}
                            testID={`onboarding-trust-${index}`}
                        >
                            <Name name={o.name} query={query} />
                        </SuggestRow>
                    ))}
                </SuggestOverlay>
            ) : null}
        </>
    );
}

const styles = StyleSheet.create({
    match: { fontWeight: '700' },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
    retryText: { fontSize: 15, lineHeight: 23, fontWeight: '600' },
});
