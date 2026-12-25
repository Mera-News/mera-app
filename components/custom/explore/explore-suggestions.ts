// The setup sheet's "Add" suggestions (owner default): countries first, the reader's place countries whose
// page is hidden and the countries of publication tabs with no page, then up to 6 publications from the
// reader's first country that publish in their language, minus tabs and muted ones (a star alone does not count). Countries come from the ISO
// list on the phone (never the server); the publications are onboarding's outlet fill.
import { useEffect, useMemo, useState } from 'react';

import { orderOutlets, type Outlet } from '@/components/custom/onboarding/flow/use-outlets';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { alpha3ToAlpha2 } from '@/components/custom/locations/location-display';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { getFacts } from '@/lib/database/services/fact-service';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { foldedName, townOfHome, type OwnTown } from '@/lib/explore/place-pages';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

const PUBLICATION_CAP = 6;
const FILL_PAGE = 40;

/** Alpha-2 codes to offer: hidden place countries, then the publication tabs' countries, none with a page. */
export function suggestedCountries(
    placeAlpha3s: readonly string[],
    tabAlpha3s: readonly (string | null | undefined)[],
    pageAlpha2s: ReadonlySet<string>,
): string[] {
    const out: string[] = [];
    for (const a3 of [...placeAlpha3s, ...tabAlpha3s]) {
        const a2 = a3 ? alpha3ToAlpha2(a3)?.toUpperCase() : null;
        if (a2 && !pageAlpha2s.has(a2) && !out.includes(a2)) out.push(a2);
    }
    return out;
}

/** Publications to offer: the fill in the reader's language, minus tabs and muted ones, at most 6.
 *  `muted` holds publisher ids and normalized names (useExplorePages). */
export function suggestedPublications(
    fill: readonly NewsPublisher[],
    languageBase: string | null,
    tabIds: ReadonlySet<string>,
    muted: ReadonlySet<string>,
): Outlet[] {
    return orderOutlets([], new Map(), fill, languageBase)
        .filter((o) => !tabIds.has(o.id) && !muted.has(o.id) && !muted.has(normalizePrefName(o.name)))
        .slice(0, PUBLICATION_CAP);
}

/** The first country's publishers, fetched once per open of the sheet. */
export function useSuggestedPublications(firstCountryAlpha3: string | null, tabIds: ReadonlySet<string>, muted: ReadonlySet<string>): Outlet[] {
    const languageBase = baseLang(useAppLanguage());
    const [fill, setFill] = useState<readonly NewsPublisher[]>([]);
    useEffect(() => {
        if (!firstCountryAlpha3) return undefined;
        let live = true;
        SourceService.getNewsPublishers({ countryCode: firstCountryAlpha3, first: FILL_PAGE })
            .then((res) => live && setFill(res.newsPublishers))
            .catch((error) => logger.warn('[explore] suggestions not loaded', { error: String(error) }));
        return () => {
            live = false;
        };
    }, [firstCountryAlpha3]);
    return useMemo(() => suggestedPublications(fill, languageBase, tabIds, muted), [fill, languageBase, tabIds, muted]);
}

const townName = (t: OwnTown) => `${t.countryCode}|${foldedName(t.city)}`;
export const townKey = (t: OwnTown) => `${townName(t)}|${foldedName(t.region ?? '')}`;

/** Two provinces are two towns; a town with no province is the one of the same name that has one. */
function distinctTowns(towns: readonly OwnTown[]): OwnTown[] {
    const byKey = new Map(towns.map((t) => [townKey(t), t]));
    const placed = new Set([...byKey.values()].filter((t) => t.region).map(townName));
    return [...byKey.values()].filter((t) => t.region || !placed.has(townName(t)));
}

/** The towns of the reader's Places (only rows from the old setup hold one) and of their home and
 *  second-home facts, read once per open of the sheet. Nothing is sent. */
export function useOwnTowns(): readonly OwnTown[] {
    const [towns, setTowns] = useState<readonly OwnTown[]>([]);
    useEffect(() => {
        if (!PLACE_TABS_ENABLED) return undefined;
        let live = true;
        Promise.all([getAllLocations(), getFacts()]).then(
            ([rows, facts]) => {
                const found: OwnTown[] = [];
                for (const { countryCode, region, city } of rows) {
                    if (city) found.push({ countryCode: countryCode.toUpperCase(), region, city });
                }
                for (const fact of facts) {
                    const town = townOfHome(fact.statement);
                    if (town) found.push(town);
                }
                if (live) setTowns(distinctTowns(found));
            },
            () => logger.warn('[explore] towns not read'),
        );
        return () => {
            live = false;
        };
    }, []);
    return towns;
}
