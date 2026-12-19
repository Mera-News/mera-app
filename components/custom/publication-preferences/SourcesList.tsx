// The one source list for onboarding's "Publications I trust" and You > Sources (owner: one list, one look).
// With nothing typed it shows the host's own rows; once the reader types it shows the publication search,
// every state named (too short, searching, failed, none), because a search that shows nothing reads as
// broken. Sources also finds countries above the hits and opens pages; onboarding stays in the wizard, so
// there a row tap stars it and there is no Not preferred. Nothing typed is stored.
// Onboarding keeps every publication seen starred right under the input, in the order they were starred,
// and never drops one, even on unstar (a row never jumps under a finger); a starred search hit joins them.
// Explore's setup sheet (host 'explore') searches publications AND countries with a `draft`: a country's +
// adds it to the draft, an unfollowed publication's + adds it through `draft.add` (the sheet commits and
// closes), a followed one keeps its lit star to unfollow in the draft, and a country already a page is hidden.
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
import type { FollowablePublication } from './follow-publication';
import SourceRow from './SourceRow';
import { usePublicationRowPrefs, type FollowDraft } from './use-publication-row-prefs';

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

export type SourcesHost = 'onboarding' | 'settings' | 'explore';

/** Explore's draft: follows through `follow`, countries through `hasCountry` / `addCountry` (alpha-2), and
 *  `add` for an unfollowed publication's +. */
export interface ExploreSourcesDraft {
    readonly follow: FollowDraft;
    readonly add: (pub: FollowablePublication) => void;
    readonly hasCountry: (alpha2: string) => boolean;
    readonly addCountry: (alpha2: string, name: string) => void;
}

// The code only: the page names the country in the app language at render.
const openCountry = (alpha3: string) => router.push({ pathname: '/logged-in/sources-publishers', params: { countryCode: alpha3 } });

export default function SourcesList({
    query,
    items,
    host,
    heading,
    draft,
}: {
    readonly query: string;
    readonly items: readonly SourceItem[];
    readonly host: SourcesHost;
    /** Shown between the pinned rows and the host's own rows (onboarding: "A few from ..."), so a starred hit from elsewhere never sits under it. */
    readonly heading?: React.ReactNode;
    /** Host 'explore' only. */
    readonly draft?: ExploreSourcesDraft;
}) {
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const settings = host === 'settings';
    const explore = host === 'explore';
    const onboarding = host === 'onboarding';
    // A tagged row leaves Settings' list when unstarred, so the unstar offers Undo there.
    const prefs = usePublicationRowPrefs({ undoUnstar: settings, draft: explore ? draft?.follow : undefined });
    const trimmed = useDebouncedValue(query, 300).trim();
    const [results, setResults] = useState<PublisherSearchHit[]>([]);
    const [searching, setSearching] = useState(false);
    const [searched, setSearched] = useState(false);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    // Onboarding: the starred rows, in star order, never removed.
    const [pinned, setPinned] = useState<SourceItem[]>([]);
    // Search hits the reader tapped, pinned once the star lands.
    const [tappedHits, setTappedHits] = useState<readonly SourceItem[]>([]);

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
        () => (!onboarding && trimmed.length >= MIN_QUERY_LENGTH ? searchSourceCountries(trimmed, appLanguage) : []),
        [onboarding, trimmed, appLanguage],
    );
    const help = <InheritedStarHelp country={prefs.helpCountry} onClose={prefs.closeHelp} />;

    const pinnedKeys = new Set(pinned.map((p) => p.key));
    const newlyStarred = !onboarding
        ? []
        : [...items, ...tappedHits].filter(
              (i, n, all) =>
                  i.kind === 'publisher' &&
                  !pinnedKeys.has(i.key) &&
                  all.findIndex((o) => o.key === i.key) === n &&
                  prefs.publisherRow({ publisherId: i.publisherId ?? i.key, rawName: i.rawName, countryCode: i.countryCode, sourceNames: i.sourceNames }).starred,
          );
    const newlyKey = newlyStarred.map((i) => i.key).join('\n');
    useEffect(() => {
        if (newlyStarred.length) setPinned((prev) => [...prev, ...newlyStarred.filter((i) => !prev.some((p) => p.key === i.key))]);
        // The keys say what changed; the items are read with them.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newlyKey]);

    // withCountry: search hits and Settings' rows name their country; onboarding's own outlets are the reader's.
    const publisherRow = (
        p: { publisherId: string | null; key: string; rawName: string; countryCode: string | null; sourceNames?: readonly string[] },
        testID: string,
        withCountry: boolean,
    ) => {
        const row = prefs.publisherRow({ publisherId: p.publisherId ?? p.key, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames });
        const onStar = (shownAs: string) => {
            if (onboarding && !pinnedKeys.has(p.key) && !tappedHits.some((h) => h.key === p.key)) {
                const hit: SourceItem = { kind: 'publisher', key: p.key, publisherId: p.publisherId, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames, testID: `onboarding-masthead-${p.key}` };
                setTappedHits((prev) => [...prev, hit]);
            }
            row.onStar(shownAs);
        };
        const pub = { publisherId: p.publisherId ?? p.key, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames };
        const add = explore && draft && !row.starred ? () => draft.add(pub) : undefined;
        return (
            <SourceRow
                key={p.key}
                {...row}
                onStar={add ? undefined : onStar}
                onAdd={add}
                country={withCountry && p.countryCode ? { alpha3: p.countryCode, name: localizedCountryName(p.countryCode, appLanguage) } : null}
                onNotPreferred={settings ? row.onNotPreferred : undefined}
                rawName={p.rawName}
                onPress={settings ? () => openPublicationPage({ publisherId: p.publisherId, rawName: p.rawName, countryCode: p.countryCode }) : undefined}
                testID={testID}
            />
        );
    };

    if (!query.trim()) {
        return (
            <View testID={settings ? 'sources-list' : 'onboarding-mastheads'}>
                {(settings ? items : [...pinned, ...items.filter((i) => !pinnedKeys.has(i.key))]).map((item, index) => {
                    const row =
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
                        );
                    if (settings || index !== pinned.length || !heading) return row;
                    return (
                        <React.Fragment key={item.key}>
                            {heading}
                            {row}
                        </React.Fragment>
                    );
                })}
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
            {!failed && !searching && searched && results.length === 0 && countryHits.length === 0 ? (
                <Text size="sm" className="text-ink-2">{t('subscriptions.searchNoResults')}</Text>
            ) : null}
            {tooShort ? null : (
                <View>
                    {countryHits.map((c) =>
                        explore ? (
                            draft?.hasCountry(c.alpha2) ? null : (
                                <SourceRow
                                    key={c.alpha3}
                                    rawName={c.name}
                                    flagAlpha2={c.alpha2}
                                    onAdd={() => draft?.addCountry(c.alpha2, c.name)}
                                    testID={`sources-country-${c.alpha3}`}
                                />
                            )
                        ) : (
                            <SourceRow key={c.alpha3} rawName={c.name} onPress={() => openCountry(c.alpha3)} testID={`sources-country-${c.alpha3}`} />
                        ),
                    )}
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
