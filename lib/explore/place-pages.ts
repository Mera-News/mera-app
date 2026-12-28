// Explore's region and town tabs: the client's list of them, read and written for the screen. With
// PLACE_TABS_ENABLED off nothing is read. Neither is ever stored with a user: errors here carry no name.
import { useFocusEffect } from 'expo-router';
import type { TFunction } from 'i18next';
import { useCallback, useEffect, useState } from 'react';

import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
    addBrowsePlace,
    explorePlaceId,
    getBrowsePlaces,
    isCountryItself,
    isRegion,
    regionOf,
    removeBrowsePlace,
    type ExplorePlace,
} from '@/lib/explore/browse-places';
import logger from '@/lib/logger';
import { useWipeEpoch } from '@/lib/stores/wipe-epoch';
import { searchPlaces } from '@/lib/place-service';

const NONE: readonly ExplorePlace[] = [];
const listeners = new Set<() => void>();

/** Null until first read. */
export function usePlacePages(): readonly ExplorePlace[] | null {
    const [places, setPlaces] = useState<readonly ExplorePlace[] | null>(null);
    const wipes = useWipeEpoch();
    const read = useCallback(() => {
        if (!PLACE_TABS_ENABLED) return;
        getBrowsePlaces().then(
            (all) => {
                // A region with no list of its own may still be stored by an earlier build.
                const next = all.filter((p) => !isRegion(p) || regionTab(p));
                setPlaces((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
            },
            (error) => {
                logger.captureException(new Error(`town tabs not read (${(error as Error)?.name})`), {
                    tags: { module: 'place-pages' },
                });
                setPlaces((prev) => prev ?? NONE);
            },
        );
    }, []);
    // On mount too, so `loaded` never waits for a focus.
    useEffect(() => {
        read();
        listeners.add(read);
        return () => {
            listeners.delete(read);
        };
    }, [read, wipes]);
    useFocusEffect(read);
    return PLACE_TABS_ENABLED ? places : NONE;
}

// One write at a time: the client reads the row, changes it and writes it back.
let tail: Promise<unknown> = Promise.resolve();
function change(job: () => Promise<unknown>): Promise<void> {
    const run = tail.then(job).then(
        () => listeners.forEach((l) => l()),
        (error) => {
            throw new Error(`town tabs not saved (${(error as Error)?.name})`);
        },
    );
    tail = run.catch(() => undefined);
    return run;
}

export const addPlacePage = (place: ExplorePlace) => change(() => addBrowsePlace(place));
export const removePlacePage = (id: string) => change(() => removeBrowsePlace(id));

/** The client's folding of a place name. */
export const foldedName = (name: string) =>
    explorePlaceId({ countryCode: '', region: null, city: '', normalized: name });

/** A bare code ("60", "ENG") is not a province's name. The news server's rule. */
export const namedRegion = (region: string | null | undefined) =>
    region && !/^[A-Z0-9]{1,4}$/.test(region) ? region : null;

/** The tab of a town's region; null where there is none: no name, a bare code, its country's own name, or
 *  England, which the news server refuses as a region (it holds nearly all British towns). */
export function regionTab(town: ExplorePlace): ExplorePlace | null {
    if (town.countryCode === 'GB' && foldedName(town.region ?? '') === foldedName('England')) return null;
    const region = namedRegion(town.region) && regionOf(town);
    return region && !isCountryItself({ ...region, normalized: region.region! }) ? region : null;
}

/** The name on a place's tab. A region says so where a town of its name has a tab too. */
export function placeName(place: ExplorePlace, listed: readonly ExplorePlace[], t: TFunction): string {
    const name = place.region ?? '';
    if (!isRegion(place)) return place.city;
    const twin = listed.some((o) => o.countryCode === place.countryCode && foldedName(o.city) === foldedName(name));
    return twin ? t('explore.regionNamed', { name }) : name;
}

const REGIONS_ADDED = 'explore_regions_added';

/** Once: a town tab from before regions had tabs gets its region's, whose news its own list ended with. */
export const ensureRegionTabs = () =>
    change(async () => {
        if (!PLACE_TABS_ENABLED || (await getSetting(REGIONS_ADDED))) return;
        for (const town of await getBrowsePlaces()) {
            const region = regionTab(town);
            if (region) await addBrowsePlace(region);
        }
        await setSetting(REGIONS_ADDED, '1');
    }).catch((error) => {
        // Not marked done, so the next launch tries again.
        logger.captureException(error, { tags: { module: 'place-pages' } });
    });

type Listed = { readonly countryCode: string; readonly region: string | null; readonly city: string };

/** The province shown beside a town: its name, or its bare code only where another listed town would
 *  otherwise look the same. */
export function shownRegion(town: Listed, listed: readonly Listed[] = []): string | null {
    const name = namedRegion(town.region);
    if (name || !town.region) return name;
    const city = foldedName(town.city);
    const alike = listed.some(
        (o) => o.countryCode === town.countryCode && o.region !== town.region && !namedRegion(o.region) && foldedName(o.city) === city,
    );
    return alike ? town.region : null;
}

const toPlace = (row: { countryCode: string; region?: string | null; city: string; normalized: string }): ExplorePlace => ({
    countryCode: row.countryCode,
    region: row.region ?? null,
    city: row.city,
    normalized: row.normalized,
});

/** Towns for what was typed, one per page id, never one that is its country. Null for a failed search. */
export async function searchTownsResult(query: string): Promise<ExplorePlace[] | null> {
    const result = await searchPlaces(query);
    if (!result.ok) return null;
    const towns = new Map<string, ExplorePlace>();
    for (const row of result.places) {
        const place = toPlace(row);
        if (!isCountryItself(place)) towns.set(explorePlaceId(place), place);
    }
    return [...towns.values()];
}
