// Explore's World and country pages, in the user's order. Explore's publication
// pages (`pub:<newsPublisherId>`) join these in
// components/custom/explore/use-explore-pages.ts, over the same stored order.
//
// Countries come from the existing scope derivation (lib/explore/scopes.ts:
// primary country, location countries, browse countries), minus hidden ones
// (`explore_suppressed_scopes`), then the stored `nav_order_world` is applied
// (lib/navigation/page-order.ts). City and region scopes are not derived at
// all, so World never has a city or region page; the places stay in Profile.
//
// TWO id formats meet here, and this file is the only place that converts:
//   page id   `country:<alpha2>` (`country:DE`), used by the nav shell, the
//             stored order and the Mera button;
//   scope id  `country:<ALPHA3>` (`country:DEU`), used by the scope list and
//             the backed-up `explore_suppressed_scopes` row. Never migrated.
// The page id comes from the scope's own `countryCodeAlpha2`, so no lookup
// table is involved. Kosovo is XK / XKK here (i18n-iso-countries), not XKX.
//
// Origin decides what removing a page does:
//   place  : a location's country. Removing HIDES it (suppress); the place and its
//            geo signal stay.
//   browse : added in Explore or Sources. Removing deletes it from the browse
//            set; nothing sits underneath it.
// A country that is both reads as `place`, the representation the page carries.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { combineLatest } from 'rxjs';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { removePlacePage } from '@/lib/explore/place-pages';
import logger from '@/lib/logger';
import { readHomeTown, writeHomeTown } from '@/lib/subscription/ensure-country-fact';
import { applyPageOrder, usePageOrderStore, type CountryPageId } from '@/lib/navigation/page-order';
import { useWipeEpoch } from '@/lib/stores/wipe-epoch';
import { addBrowseCountry, getBrowseCountries, removeBrowseCountry } from '@/lib/explore/browse-countries';
import { getDeviceCountryAlpha2 } from '@/lib/explore/device-country';
import {
    alpha2ToAlpha3,
    deriveExploreScopes,
    electPrimaryCountry,
    type ExploreScope,
    type ScopeLocationInput,
} from '@/lib/explore/scopes';
import { ownCountry } from '@/lib/news-harness/persona-management/fact-places';
import { addSuppressedScopeId, getSuppressedScopeIds, removeSuppressedScopeId } from '@/lib/explore/suppressed-scopes';

export type WorldPageId = 'world' | CountryPageId;
export type WorldPageOrigin = 'world' | 'place' | 'browse';

export interface WorldPage {
    readonly id: WorldPageId;
    readonly scope: ExploreScope;
    readonly origin: WorldPageOrigin;
}

export interface WorldPageInputs {
    readonly locations: readonly ScopeLocationInput[];
    readonly deviceCountryAlpha2: string | null | undefined;
    readonly browseCountries: readonly string[];
    readonly suppressedScopeIds: readonly string[];
    readonly storedOrder: readonly string[] | null | undefined;
    /** The reader's own country (alpha-2, `ownCountry`): its page and code come first. */
    readonly ownCountry?: string | null;
}

/** Alpha-3 codes that come from places: the elected primary country (the
 *  reader's own country, else the first place, else the device region) plus
 *  every location's country. */
function placeAlpha3s(
    locations: readonly ScopeLocationInput[],
    deviceCountryAlpha2: string | null | undefined,
    own: string | null = null,
): Set<string> {
    const set = new Set<string>();
    const primary = electPrimaryCountry(locations, deviceCountryAlpha2, own);
    if (primary?.countryCodeAlpha3) set.add(primary.countryCodeAlpha3);
    for (const loc of locations) {
        const a3 = alpha2ToAlpha3(loc.countryCode);
        if (a3) set.add(a3);
    }
    return set;
}

/** The scope's page id: `world`, or `country:<alpha2>`. */
export function worldPageId(scope: ExploreScope): WorldPageId {
    return scope.kind === 'world' ? 'world' : `country:${scope.countryCodeAlpha2 ?? ''}`;
}

/** World pages in display order. Pure.
 *
 *  Only countries the READER chose make pages (owner): their Places (location
 *  rows, including those derived from what they told Mera, visible and
 *  removable there) and the countries they added. Never the device region:
 *  that fallback is passed as null here, so a phone set to India with nothing
 *  chosen shows World alone. The device region still ranks and suggests
 *  elsewhere (`electPrimaryCountry` callers outside this function). */
export function deriveWorldPages(input: WorldPageInputs): WorldPage[] {
    const suppressed = new Set(input.suppressedScopeIds);
    const own = input.ownCountry ?? null;
    const places = placeAlpha3s(input.locations, null, own);
    const pages: WorldPage[] = [];
    for (const scope of deriveExploreScopes(input.locations, null, input.browseCountries, own)) {
        if (scope.kind === 'world') {
            pages.push({ id: 'world', scope, origin: 'world' });
        } else if (scope.kind === 'country' && scope.countryCodeAlpha2 && !suppressed.has(scope.id)) {
            const origin = places.has(scope.countryCodeAlpha3 ?? '') ? 'place' : 'browse';
            pages.push({ id: worldPageId(scope), scope, origin });
        }
    }
    const byId = new Map(pages.map((p) => [p.id as string, p]));
    return applyPageOrder(input.storedOrder, pages.map((p) => p.id)).map((id) => byId.get(id)!);
}

// ── Writes ──────────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
function notify(): void {
    for (const l of listeners) l();
}

function normalizeAlpha2(alpha2: string): string {
    return alpha2.trim().toUpperCase();
}

function locationService(): typeof import('@/lib/database/services/location-service') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/database/services/location-service');
}

function factService(): typeof import('@/lib/database/services/fact-service') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/database/services/fact-service');
}

/** Add a country page (alpha-2). Also un-hides it: a hidden place country
 *  would otherwise stay hidden behind the add. Same rule as Sources' "+". */
export async function addWorldCountry(alpha2: string): Promise<void> {
    const code = normalizeAlpha2(alpha2);
    const alpha3 = alpha2ToAlpha3(code);
    if (!alpha3) return;
    try {
        await Promise.all([addBrowseCountry(code), removeSuppressedScopeId(`country:${alpha3}`)]);
    } finally {
        notify();
    }
}

/** Remove a country page (alpha-2). Hides a place country, deletes a browse
 *  country. The origin is decided here from the current locations. */
export async function removeWorldCountry(alpha2: string): Promise<void> {
    const code = normalizeAlpha2(alpha2);
    const alpha3 = alpha2ToAlpha3(code);
    if (!alpha3) return;
    try {
        const locations: ScopeLocationInput[] = await locationService().getAll();
        // No device region, as in deriveWorldPages: it would hide the phone's own country for good.
        if (placeAlpha3s(locations, null).has(alpha3)) {
            await addSuppressedScopeId(`country:${alpha3}`);
        } else {
            await removeBrowseCountry(code);
        }
        // A town with no tab of its own goes with its country, or it is offered as the home later.
        if (!PLACE_TABS_ENABLED) await forgetTown(code);
    } finally {
        notify();
    }
}

async function forgetTown(code: string): Promise<void> {
    try {
        const town = await readHomeTown();
        if (town?.countryCode !== code) return;
        await removePlacePage(town.placeId);
        await writeHomeTown(null);
    } catch (error) {
        // The name alone: the words could carry the town.
        logger.warn('[world-pages] town not forgotten', { error: (error as Error)?.name });
    }
}

// ── The hook ────────────────────────────────────────────────────────────────

/** Keep the previous state when a re-read found nothing new, so equal re-reads
 *  return the SAME arrays (search scroll restore and every page panel's memo
 *  depend on it). The inputs are short, so a string compare is cheap. */
function keepIfEqual<T>(prev: T, next: T): T {
    return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
}

/**
 * World pages for the World tab. Locations are observed only while the screen
 * is focused (tabs stay mounted); browse and hidden countries are re-read on
 * focus (another screen may have changed them) and after every add or remove.
 * `loaded` turns true once locations have emitted, so a caller never fetches
 * against the device-country fallback that shows before that. `countries` are
 * the reader's Places as alpha-3: the reader's own country first (`ownCountry`:
 * the residence fact, else the onboarding country), then as added; never the device region, which World sends so a story prefers a copy
 * from one of them. That order decides which countries fit the client's cap of 10.
 */
export function useWorldPages(): { pages: WorldPage[]; loaded: boolean; countries: readonly string[] } {
    const [locations, setLocations] = useState<ScopeLocationInput[]>([]);
    const [own, setOwn] = useState<string | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [browseCountries, setBrowseCountries] = useState<string[]>([]);
    const [suppressedScopeIds, setSuppressedScopeIds] = useState<string[]>([]);
    const storedOrder = usePageOrderStore((s) => s.stored);
    const wipes = useWipeEpoch();
    const deviceCountryAlpha2 = useMemo(() => getDeviceCountryAlpha2(), []);

    const readSettings = useCallback(() => {
        Promise.all([getBrowseCountries(), getSuppressedScopeIds()])
            .then(([browse, suppressed]) => {
                setBrowseCountries((prev) => keepIfEqual(prev, browse));
                setSuppressedScopeIds((prev) => keepIfEqual(prev, suppressed));
            })
            .catch((err: unknown) => {
                logger.captureException(err, { tags: { module: 'world-pages', method: 'readSettings' } });
            });
    }, []);

    useEffect(() => {
        listeners.add(readSettings);
        return () => {
            listeners.delete(readSettings);
        };
    }, [readSettings]);

    useFocusEffect(
        useCallback(() => {
            readSettings();
            const sub = combineLatest([locationService().observeAll(), factService().observeFacts()]).subscribe(
                ([rows, facts]) => {
                    const next = rows.map((l) => ({ countryCode: l.countryCode }));
                    setLocations((prev) => keepIfEqual(prev, next));
                    setOwn(ownCountry(facts, rows));
                    setLoaded(true);
                },
            );
            return () => sub.unsubscribe();
            // eslint-disable-next-line react-hooks/exhaustive-deps -- wipes: a wipe kills the subscription.
        }, [readSettings, wipes]),
    );

    const pages = useMemo(
        () =>
            deriveWorldPages({
                locations,
                deviceCountryAlpha2,
                browseCountries,
                suppressedScopeIds,
                storedOrder,
                ownCountry: own,
            }),
        [locations, deviceCountryAlpha2, browseCountries, suppressedScopeIds, storedOrder, own],
    );
    // Own country first: the client sends at most 10, keeping the first ones.
    const countries = useMemo(() => [...placeAlpha3s(locations, null, own)], [locations, own]);
    return { pages, loaded, countries };
}
