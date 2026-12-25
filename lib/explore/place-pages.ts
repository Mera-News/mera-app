// Explore's town tabs: the client's list of them, read and written for the screen. With PLACE_TABS_ENABLED
// off nothing is read. A town is never stored with a user: errors here carry no name.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import {
    addBrowsePlace,
    explorePlaceId,
    getBrowsePlaces,
    isCountryItself,
    removeBrowsePlace,
    type ExplorePlace,
} from '@/lib/explore/browse-places';
import logger from '@/lib/logger';
import { searchPlaces } from '@/lib/place-service';

const NONE: readonly ExplorePlace[] = [];
const listeners = new Set<() => void>();

/** Null until first read. */
export function usePlacePages(): readonly ExplorePlace[] | null {
    const [places, setPlaces] = useState<readonly ExplorePlace[] | null>(null);
    const read = useCallback(() => {
        if (!PLACE_TABS_ENABLED) return;
        getBrowsePlaces().then(
            (next) => setPlaces((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)),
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
    }, [read]);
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

/** A bare code ("60", "ENG") is not a province's name. */
export const namedRegion = (region: string | null | undefined) =>
    region && !/^(\d+|[A-Z]{1,3})$/.test(region) ? region : null;

const toPlace = (row: { countryCode: string; region?: string | null; city: string; normalized: string }): ExplorePlace => ({
    countryCode: row.countryCode,
    region: row.region ?? null,
    city: row.city,
    normalized: row.normalized,
});

/** Towns for what was typed, one per page id, never one that is its country. A failed search finds none. */
export async function searchTowns(query: string): Promise<ExplorePlace[]> {
    const result = await searchPlaces(query);
    if (!result.ok) return [];
    const towns = new Map<string, ExplorePlace>();
    for (const row of result.places) {
        const place = toPlace(row);
        if (!isCountryItself(place)) towns.set(explorePlaceId(place), place);
    }
    return [...towns.values()];
}

/** A town of the reader's Places, not yet matched to the place list. */
export interface OwnTown {
    readonly countryCode: string;
    readonly region: string | null;
    readonly city: string;
}

/** The place list's row for the reader's town: the same name, country and, if known, province. Sends the
 *  town's name; call it on a tap only. 'none': no such row. */
export async function findTown(town: OwnTown): Promise<ExplorePlace | 'none' | 'failed'> {
    const result = await searchPlaces(town.city);
    if (!result.ok) return 'failed';
    const name = foldedName(town.city);
    const region = namedRegion(town.region);
    const row = result.places.find(
        (p) =>
            p.countryCode === town.countryCode &&
            (!region || foldedName(p.region ?? '') === foldedName(region)) &&
            [p.city, p.normalized, ...(p.search_keys ?? [])].some((n) => foldedName(n) === name),
    );
    return row ? toPlace(row) : 'none';
}
