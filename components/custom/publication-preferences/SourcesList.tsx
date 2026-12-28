// You > Sources' list. With nothing typed it shows the host's own rows; once the reader types it shows the
// publication search, every state named (too short, searching, failed, none), because a search that shows
// nothing reads as broken. Sources also finds countries above the hits and opens pages. Nothing typed is stored.
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { openPublicationPage } from '@/components/custom/publication-page/open-publication-page';
import { Button, ButtonText } from '@/components/ui/button';
import { HStack } from '@/components/ui/hstack';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import type { PublisherSearchHit } from '@/lib/generated/graphql-types';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import { searchSourceCountries, localizedCountryName } from './country-search';
import { InheritedStarHelp } from './PublicationControlRow';
import SourceRow from './SourceRow';
import { usePublicationRowPrefs } from './use-publication-row-prefs';

/** The server rejects a shorter query (BadRequestException). */
const MIN_QUERY_LENGTH = 2;

export type SourceItem =
    | {
          readonly kind: 'publisher';
          readonly key: string;
          /** Null for a preference row whose publisher this phone does not know. */
          readonly publisherId: string | null;
          readonly rawName: string;
          readonly countryCode: string | null;
          readonly sourceNames?: readonly string[];
          readonly testID: string;
      }
    | {
          readonly kind: 'country';
          readonly key: string;
          readonly alpha2: string;
          readonly alpha3: string;
          /** The English name the stored row carries. */
          readonly label: string;
          readonly testID: string;
      };

// The code only: the page names the country in the app language at render.
const openCountry = (alpha3: string) => router.push({ pathname: '/logged-in/sources-publishers', params: { countryCode: alpha3 } });

export default function SourcesList({ query, items }: { readonly query: string; readonly items: readonly SourceItem[] }) {
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    // A tagged row leaves this list when unstarred, so the unstar offers Undo.
    const prefs = usePublicationRowPrefs({ undoUnstar: true });
    const trimmed = useDebouncedValue(query, 300).trim();
    const [results, setResults] = useState<PublisherSearchHit[]>([]);
    const [searching, setSearching] = useState(false);
    const [searched, setSearched] = useState(false);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (trimmed.length < MIN_QUERY_LENGTH) {
            setResults([]);
            setSearched(false);
            setFailed(false);
            return undefined;
        }
        let cancelled = false;
        setSearching(true);
        setFailed(false);
        // The previous rows stay until these land, or a row unmounts under a finger.
        SourceService.searchPublishers({ query: trimmed, first: 20 })
            .then((res) => {
                if (cancelled) return;
                setResults(res.publishers ?? []);
                setSearched(true);
            })
            .catch((error) => {
                if (cancelled) return;
                setFailed(true);
                setResults([]);
                logger.captureException(error, { tags: { component: 'SourcesList', method: 'searchPublishers' } });
            })
            .finally(() => {
                if (!cancelled) setSearching(false);
            });
        return () => {
            cancelled = true;
        };
    }, [trimmed, attempt]);

    const countryHits = useMemo(
        () => (trimmed.length >= MIN_QUERY_LENGTH ? searchSourceCountries(trimmed, appLanguage) : []),
        [trimmed, appLanguage],
    );
    // The reader's own publications also match by the name on screen, which the server does not search. One
    // the server did return stays a hit: a star must not move the row from under the finger.
    const shownNames = usePublicationDisplayStore((s) => s.names);
    const needle = trimmed.toLowerCase();
    const own = items.flatMap((i) => (i.kind === 'publisher' ? [i] : []));
    const mine = trimmed.length < MIN_QUERY_LENGTH ? [] : own.filter(
        (i) =>
            !results.some((hit) => i.publisherId === hit._id || i.rawName === hit.name) &&
            [i.rawName, shownNames[i.rawName] ?? ''].some((n) => n.toLowerCase().includes(needle)),
    );
    const help = <InheritedStarHelp country={prefs.helpCountry} onClose={prefs.closeHelp} />;

    const publisherRow = (p: { publisherId: string | null; key: string; rawName: string; countryCode: string | null; sourceNames?: readonly string[] }, testID: string) => (
        <SourceRow
            key={p.key}
            {...prefs.publisherRow({ publisherId: p.publisherId ?? p.key, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames })}
            country={p.countryCode ? { alpha3: p.countryCode, name: localizedCountryName(p.countryCode, appLanguage) } : null}
            rawName={p.rawName}
            onPress={() => openPublicationPage({ publisherId: p.publisherId, rawName: p.rawName, countryCode: p.countryCode })}
            testID={testID}
        />
    );

    if (!query.trim()) {
        return (
            <View testID="sources-list">
                {items.map((item) =>
                    item.kind === 'publisher' ? (
                        publisherRow(item, item.testID)
                    ) : (
                        <SourceRow
                            key={item.key}
                            {...prefs.storedCountryRow(item)}
                            rawName={localizedCountryName(item.alpha3, appLanguage)}
                            onPress={() => openCountry(item.alpha3)}
                            testID={item.testID}
                        />
                    ),
                )}
                {help}
            </View>
        );
    }

    const tooShort = trimmed.length < MIN_QUERY_LENGTH;
    return (
        <VStack space="sm">
            {tooShort ? <Text size="sm" className="text-ink-2">{t('subscriptions.searchTooShort')}</Text> : null}
            {!tooShort && searching ? (
                <HStack space="sm" className="items-center">
                    <Spinner size="small" />
                    <Text size="sm" className="text-ink-2">{t('subscriptions.searchInFlight')}</Text>
                </HStack>
            ) : null}
            {failed && !searching ? (
                <VStack space="sm" className="items-start">
                    <Text size="sm" className="text-ink-2">{t('subscriptions.searchError')}</Text>
                    {/* The 44 pt floor on the wrapping View (a sm Button is ~31 pt); hitSlop carries the touch to it. */}
                    <View style={styles.retryFrame} testID="sources-search-retry-frame">
                        <Button action="secondary" size="sm" hitSlop={8} onPress={() => setAttempt((n) => n + 1)} testID="sources-search-retry">
                            <ButtonText>{t('auth.tryAgain')}</ButtonText>
                        </Button>
                    </View>
                </VStack>
            ) : null}
            {!tooShort && !failed && !searching && searched && results.length === 0 && countryHits.length === 0 && mine.length === 0 ? (
                <Text size="sm" className="text-ink-2">{t('subscriptions.searchNoResults')}</Text>
            ) : null}
            {tooShort ? null : (
                <View>
                    {countryHits.map((c) => (
                        <SourceRow key={c.alpha3} rawName={c.name} onPress={() => openCountry(c.alpha3)} testID={`sources-country-${c.alpha3}`} />
                    ))}
                    {mine.map((item) => publisherRow(item, item.testID))}
                    {results.map((hit) =>
                        publisherRow(
                            {
                                publisherId: hit._id,
                                key: hit._id,
                                rawName: hit.name,
                                countryCode: hit.country_code,
                                sourceNames: own.find((i) => i.publisherId === hit._id)?.sourceNames,
                            },
                            `sources-hit-${hit._id}`,
                        ),
                    )}
                </View>
            )}
            {help}
        </VStack>
    );
}

const styles = StyleSheet.create({
    retryFrame: { minHeight: 44, justifyContent: 'center' },
});
