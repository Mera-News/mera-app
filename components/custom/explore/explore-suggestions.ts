// The setup sheet's "Add" suggestions (owner default): countries first, the reader's place countries whose
// page is hidden and the countries of followed publications with no page, then up to 6 publications from the
// reader's first country that publish in their language, minus followed and muted ones. Countries come from the ISO
// list on the phone (never the server); the publications are onboarding's outlet fill.
import { useEffect, useMemo, useState } from 'react';

import { orderOutlets, type Outlet } from '@/components/custom/onboarding/flow/use-outlets';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { alpha3ToAlpha2 } from '@/components/custom/locations/location-display';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

const PUBLICATION_CAP = 6;
const FILL_PAGE = 40;

/** Alpha-2 codes to offer: hidden place countries, then followed publications' countries, none with a page. */
export function suggestedCountries(
    placeAlpha3s: readonly string[],
    followedAlpha3s: readonly (string | null | undefined)[],
    pageAlpha2s: ReadonlySet<string>,
): string[] {
    const out: string[] = [];
    for (const a3 of [...placeAlpha3s, ...followedAlpha3s]) {
        const a2 = a3 ? alpha3ToAlpha2(a3)?.toUpperCase() : null;
        if (a2 && !pageAlpha2s.has(a2) && !out.includes(a2)) out.push(a2);
    }
    return out;
}

/** Publications to offer: the fill in the reader's language, minus followed and muted ones, at most 6.
 *  `muted` holds publisher ids and normalized names (useExplorePages). */
export function suggestedPublications(
    fill: readonly NewsPublisher[],
    languageBase: string | null,
    followedIds: ReadonlySet<string>,
    muted: ReadonlySet<string>,
): Outlet[] {
    return orderOutlets([], new Map(), fill, languageBase)
        .filter((o) => !followedIds.has(o.id) && !muted.has(o.id) && !muted.has(normalizePrefName(o.name)))
        .slice(0, PUBLICATION_CAP);
}

/** The first country's publishers, fetched once per open of the sheet. */
export function useSuggestedPublications(firstCountryAlpha3: string | null, followedIds: ReadonlySet<string>, muted: ReadonlySet<string>): Outlet[] {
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
    return useMemo(() => suggestedPublications(fill, languageBase, followedIds, muted), [fill, languageBase, followedIds, muted]);
}
