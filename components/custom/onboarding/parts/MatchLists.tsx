// The matches under a place or publication field: setup's two questions and Explore's add field draw the same rows.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { alpha3ToAlpha2 } from '@/components/custom/locations/location-display';
import type { SourceCountryHit } from '@/components/custom/publication-preferences/country-search';
import { PlaceRow } from '@/components/custom/publication-preferences/SourceRow';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';

import type { Outlet } from '../flow/use-outlets';
import { SHEET_MAX_SCALE } from './BlankSentence';
import SuggestOverlay, { SuggestNote, SuggestRow, type SuggestPlace } from './SuggestOverlay';

type ListProps = SuggestPlace & {
    readonly searching?: boolean;
    readonly failed?: boolean;
    readonly onRetry?: () => void;
    readonly noMatch: boolean;
    readonly testID: string;
};

function Retry({ onPress, testID }: { onPress?: () => void; testID: string }) {
    const { t } = useTranslation();
    const colors = useColors();
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('auth.tryAgain')} style={styles.retry} testID={testID}>
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.retryText, { color: colors.accentText }]}>
                {t('auth.tryAgain')}
            </Text>
        </Pressable>
    );
}

export function PlaceMatchList({
    countries,
    towns,
    has,
    onCountry,
    onTown,
    searching,
    failed,
    onRetry,
    noMatch,
    testID,
    ...place
}: ListProps & {
    readonly countries: readonly SourceCountryHit[];
    readonly towns: readonly ExplorePlace[];
    /** Page ids that have a tab: their rows carry a check. */
    readonly has?: (pageId: string) => boolean;
    readonly onCountry: (hit: SourceCountryHit) => void;
    readonly onTown: (place: ExplorePlace) => void;
}) {
    const { t } = useTranslation();
    return (
        <SuggestOverlay {...place} testID={`${testID}-list`}>
            {searching ? <SuggestNote>{t('subscriptions.searchInFlight')}</SuggestNote> : null}
            {failed ? <SuggestNote>{t('subscriptions.searchError')}</SuggestNote> : null}
            {failed ? <Retry onPress={onRetry} testID={`${testID}-retry`} /> : null}
            {noMatch ? <SuggestNote>{t('onboarding.v2.country.townNoMatch')}</SuggestNote> : null}
            {countries.map((hit) => (
                <SuggestRow
                    key={hit.alpha2}
                    flagAlpha2={hit.alpha2}
                    label={hit.name}
                    checked={has?.(`country:${hit.alpha2}`)}
                    onPress={() => onCountry(hit)}
                    testID={`${testID}-${hit.alpha2}`}
                >
                    {hit.name}
                </SuggestRow>
            ))}
            {towns.map((town, i) => (
                <View key={explorePlaceId(town)} style={styles.town}>
                    <PlaceRow
                        town={town}
                        listed={towns}
                        maxScale={SHEET_MAX_SCALE}
                        checked={has?.(explorePlaceId(town))}
                        onPress={() => onTown(town)}
                        testID={`${testID}-town-${i}`}
                    />
                </View>
            ))}
        </SuggestOverlay>
    );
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

export function PublicationMatchList({
    query,
    rows,
    has,
    labelOf,
    onPick,
    searching,
    failed,
    onRetry,
    noMatch,
    testID,
    ...place
}: ListProps & {
    readonly query: string;
    readonly rows: readonly Outlet[];
    readonly has?: (o: Outlet) => boolean;
    /** What a row says when read aloud. */
    readonly labelOf: (o: Outlet) => string;
    readonly onPick: (o: Outlet) => void;
}) {
    const { t } = useTranslation();
    return (
        <SuggestOverlay {...place} testID={`${testID}-list`}>
            {searching ? <SuggestNote>{t('subscriptions.searchInFlight')}</SuggestNote> : null}
            {failed ? <SuggestNote>{t('subscriptions.searchError')}</SuggestNote> : null}
            {failed ? <Retry onPress={onRetry} testID={`${testID}-retry`} /> : null}
            {noMatch ? <SuggestNote>{t('subscriptions.searchNoResults')}</SuggestNote> : null}
            {rows.map((o, index) => (
                <SuggestRow
                    key={o.id}
                    flagAlpha2={alpha3ToAlpha2(o.countryCode) ?? ''}
                    label={labelOf(o)}
                    checked={has?.(o)}
                    onPress={() => onPick(o)}
                    testID={`${testID}-${index}`}
                >
                    <Name name={o.name} query={query} />
                </SuggestRow>
            ))}
        </SuggestOverlay>
    );
}

const styles = StyleSheet.create({
    town: { paddingHorizontal: 12 },
    match: { fontWeight: '700' },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
    retryText: { fontSize: 15, lineHeight: 23, fontWeight: '600' },
});
