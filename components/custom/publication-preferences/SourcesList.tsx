// You > Sources' list. With nothing typed it shows the host's own rows; once the reader types it shows the
// publication search, every state named (too short, searching, failed, none), because a search that shows
// nothing reads as broken. Sources also finds countries above the hits and opens pages. Nothing typed is stored.
// Explore's setup sheet (host 'explore') searches with a `draft`, only what its `side` holds (places, or publications): a country's +
// adds it to the draft, a publication's + adds its tab through `draft.add` (the sheet commits and closes),
// and whatever is already a tab keeps its row with the minus, never a star (owner: a row that vanished on its +
// read as not added). With town tabs on, Explore also searches towns; what is typed goes to the place search and
// nowhere else.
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
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import type { ExploreSide } from '@/lib/navigation/page-order';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { searchTownsResult } from '@/lib/explore/place-pages';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import { searchSourceCountries, localizedCountryName } from './country-search';
import { InheritedStarHelp } from './PublicationControlRow';
import type { FollowablePublication } from './follow-publication';
import SourceRow, { PlaceRow } from './SourceRow';
import { usePublicationRowPrefs } from './use-publication-row-prefs';

/** The server rejects a shorter query (BadRequestException). */
const MIN_QUERY_LENGTH = 2;
const TOWN_CAP = 5;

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

export type SourcesHost = 'settings' | 'explore';

/** Explore's draft: publication tabs through `isTab` / `add` / `remove`, countries through `hasCountry` /
 *  `addCountry` / `removeCountry` (alpha-2). */
export interface ExploreSourcesDraft {
    readonly side: ExploreSide;
    readonly isTab: (publisherId: string) => boolean;
    readonly remove: (publisherId: string) => void;
    readonly add: (pub: FollowablePublication) => void;
    readonly hasCountry: (alpha2: string) => boolean;
    readonly addCountry: (alpha2: string, name: string) => void;
    readonly removeCountry: (alpha2: string) => void;
    readonly hasPlace: (place: ExplorePlace) => boolean;
    readonly addPlace: (place: ExplorePlace) => void;
    readonly removePlace: (place: ExplorePlace) => void;
}

// The code only: the page names the country in the app language at render.
const openCountry = (alpha3: string) => router.push({ pathname: '/logged-in/sources-publishers', params: { countryCode: alpha3 } });

export default function SourcesList({
    query,
    items,
    host,
    draft,
}: {
    readonly query: string;
    readonly items: readonly SourceItem[];
    readonly host: SourcesHost;
    /** Host 'explore' only. */
    readonly draft?: ExploreSourcesDraft;
}) {
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const settings = host === 'settings';
    const explore = host === 'explore';
    // A tagged row leaves Settings' list when unstarred, so the unstar offers Undo there.
    const prefs = usePublicationRowPrefs({ undoUnstar: settings });
    const trimmed = useDebouncedValue(query, 300).trim();
    const [results, setResults] = useState<PublisherSearchHit[]>([]);
    const [searching, setSearching] = useState(false);
    const [searched, setSearched] = useState(false);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const wantsPublications = draft?.side !== 'places';
    const wantsPlaces = draft?.side !== 'publications';
    useEffect(() => {
        if (!wantsPublications || trimmed.length < MIN_QUERY_LENGTH) {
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
    }, [trimmed, attempt, wantsPublications]);

    const wantsTowns = PLACE_TABS_ENABLED && explore && !!draft && wantsPlaces && trimmed.length >= MIN_QUERY_LENGTH;
    // The answer and what it answered; null towns: the search failed.
    const [townSearch, setTownSearch] = useState<{ query: string; towns: readonly ExplorePlace[] | null } | null>(null);
    useEffect(() => {
        if (!wantsTowns) return undefined;
        let cancelled = false;
        void searchTownsResult(trimmed).then((towns) => {
            if (!cancelled) setTownSearch({ query: trimmed, towns });
        });
        return () => {
            cancelled = true;
        };
    }, [trimmed, wantsTowns, attempt]);
    // Only the answer to what is typed now: old hits never show.
    const townAnswer = wantsTowns && townSearch?.query === query.trim() ? townSearch : null;
    const townsFailed = townAnswer?.towns === null;
    const townHits = (townAnswer?.towns ?? []).slice(0, TOWN_CAP);

    const countryHits = useMemo(
        () => (wantsPlaces && trimmed.length >= MIN_QUERY_LENGTH ? searchSourceCountries(trimmed, appLanguage) : []),
        [wantsPlaces, trimmed, appLanguage],
    );
    const help = <InheritedStarHelp country={prefs.helpCountry} onClose={prefs.closeHelp} />;

    // withCountry: search hits and Settings' rows name their country.
    const publisherRow = (
        p: { publisherId: string | null; key: string; rawName: string; countryCode: string | null; sourceNames?: readonly string[] },
        testID: string,
        withCountry: boolean,
    ) => {
        const row = prefs.publisherRow({ publisherId: p.publisherId ?? p.key, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames });
        const pub = { publisherId: p.publisherId ?? p.key, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames };
        const country = withCountry && p.countryCode ? { alpha3: p.countryCode, name: localizedCountryName(p.countryCode, appLanguage) } : null;
        if (explore && draft) {
            // Tabs only: the star is for the Feed, and this sheet neither shows nor changes it.
            const tab = draft.isTab(pub.publisherId);
            return (
                <SourceRow
                    key={p.key}
                    rawName={p.rawName}
                    country={country}
                    subscribed={row.subscribed}
                    notPreferred={row.notPreferred}
                    onAdd={tab ? undefined : () => draft.add(pub)}
                    onRemove={tab ? () => draft.remove(pub.publisherId) : undefined}
                    removeLook="minus"
                    testID={testID}
                />
            );
        }
        return (
            <SourceRow
                key={p.key}
                {...row}
                country={country}
                onNotPreferred={settings ? row.onNotPreferred : undefined}
                rawName={p.rawName}
                onPress={settings ? () => openPublicationPage({ publisherId: p.publisherId, rawName: p.rawName, countryCode: p.countryCode }) : undefined}
                testID={testID}
            />
        );
    };

    if (!query.trim()) {
        return (
            <View testID="sources-list">
                {items.map((item) =>
                    item.kind === 'publisher' ? (
                        publisherRow(item, item.testID, settings)
                    ) : (
                        <SourceRow
                            key={item.key}
                            {...prefs.storedCountryRow(item)}
                            rawName={localizedCountryName(item.alpha3, appLanguage)}
                            onPress={settings ? () => openCountry(item.alpha3) : undefined}
                            testID={item.testID}
                        />
                    ),
                )}
                {help}
            </View>
        );
    }

    const tooShort = trimmed.length < MIN_QUERY_LENGTH;
    // Places alone: the town search is the only one to wait for.
    const busy = searching || (!wantsPublications && wantsTowns && !townAnswer);
    const answered = searched || !wantsPublications;
    return (
        <VStack space="sm">
            {tooShort ? <Text size="sm" className="text-ink-2">{t('subscriptions.searchTooShort')}</Text> : null}
            {!tooShort && busy ? (
                <HStack space="sm" className="items-center">
                    <Spinner size="small" />
                    <Text size="sm" className="text-ink-2">{t('subscriptions.searchInFlight')}</Text>
                </HStack>
            ) : null}
            {(failed || townsFailed) && !searching ? (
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
            {!tooShort && !failed && !busy && answered && results.length === 0 && countryHits.length === 0 && townHits.length === 0 && (!wantsTowns || townAnswer?.towns) ? (
                <Text size="sm" className="text-ink-2">{t(wantsPublications ? 'subscriptions.searchNoResults' : 'onboarding.v2.country.townNoMatch')}</Text>
            ) : null}
            {tooShort ? null : (
                <View>
                    {countryHits.map((c) =>
                        explore ? (
                            <SourceRow
                                key={c.alpha3}
                                rawName={c.name}
                                flagAlpha2={c.alpha2}
                                {...(draft?.hasCountry(c.alpha2)
                                    ? { onRemove: () => draft.removeCountry(c.alpha2) }
                                    : { onAdd: () => draft?.addCountry(c.alpha2, c.name) })}
                                removeLook="minus"
                                testID={`sources-country-${c.alpha3}`}
                            />
                        ) : (
                            <SourceRow key={c.alpha3} rawName={c.name} onPress={() => openCountry(c.alpha3)} testID={`sources-country-${c.alpha3}`} />
                        ),
                    )}
                    {townHits.map((town, i) => (
                        <PlaceRow
                            key={explorePlaceId(town)}
                            town={town}
                            listed={townHits}
                            {...(draft?.hasPlace(town) ? { onRemove: () => draft.removePlace(town) } : { onAdd: () => draft?.addPlace(town) })}
                            removeLook="minus"
                            testID={`sources-place-${i}`}
                        />
                    ))}
                    {results.map((hit) =>
                        publisherRow({ publisherId: hit._id, key: hit._id, rawName: hit.name, countryCode: hit.country_code }, `sources-hit-${hit._id}`, true),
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
