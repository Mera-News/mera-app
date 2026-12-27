// The setup answers as Explore tabs, over the rows Explore already reads: no store of its own.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useExplorePages, type ExplorePage } from '@/components/custom/explore/use-explore-pages';
import { publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import {
    followWithTab,
    unfollowPublication,
    type FollowablePublication,
} from '@/components/custom/publication-preferences/follow-publication';
import { deleteUserLocation } from '@/lib/database/services/location-persona-actions';
import { getAll as getAllLocations, setPlaceRemoved } from '@/lib/database/services/location-service';
import { removePublicationTab } from '@/lib/explore/publication-tabs';
import { getBrowseCountries, removeBrowseCountry } from '@/lib/explore/browse-countries';
import { explorePlaceId, getBrowsePlaces, type ExplorePlace } from '@/lib/explore/browse-places';
import { addPlacePage, regionTab, removePlacePage } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { addWorldCountry, deriveWorldPages, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { applyPageOrder, placeTab, setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { isNewsRow, isOwnCountryRow } from '@/lib/algorithms/place-order';
import { readHomeTown, writeHomeTown, type HomeTown } from '@/lib/subscription/ensure-country-fact';
import { toastManager } from '@/lib/toast-manager';

import { saveOnboardingCountry } from './deps';

type TownPage = Extract<ExplorePage, { readonly kind: 'place' }>;

export interface SetupTabs {
    /** Display order: World, then as `placeTab` has it, or as the reader's stored order has it. */
    readonly pages: readonly ExplorePage[];
    readonly activeId: PageId;
    /** Alpha-3 Places, for the lists, as WorldPages passes them. */
    readonly countries: readonly string[];
    readonly loaded: boolean;
    open(id: PageId): void;
    /** Question 1's answer; false: not saved. A `town` gets its region's tab and its own after its country's,
     *  and all take the place of the old answer's. */
    addCountry(alpha2: string, opts?: { town?: ExplorePlace }): Promise<boolean>;
    /** The town question 1 answered with in that country. */
    homeTown?(alpha2: string): TownPage | undefined;
    /** Its name while town tabs are off: the town has no tab then. */
    homeTownName?(alpha2: string): string | undefined;
    addPublication(pub: FollowablePublication): Promise<boolean>;
    remove(id: PageId): Promise<void>;
}

interface Pending {
    readonly page: ExplorePage;
    /** Question 1's: its next answer replaces it. */
    readonly home: boolean;
}

/** The tab of a country not yet read back from the database. */
function countryTab(code: string): ExplorePage {
    const world = deriveWorldPages({
        locations: [],
        deviceCountryAlpha2: null,
        browseCountries: [code],
        suppressedScopeIds: [],
        storedOrder: null,
    })[1];
    return { kind: 'country', id: world.id, world };
}

const storedOrder = (): readonly string[] => usePageOrderStore.getState().stored ?? [];

/** Two town ids of one country (`place:NL|...`). */
const sameCountry = (a: string, b: string): boolean => a.split('|')[0] === b.split('|')[0];
/** The region a place id lies in, as its towns' ids start; a region's own id. */
const areaOf = (id: string): string => id.slice(0, id.lastIndexOf('|') + 1);

const placePage = (place: ExplorePlace): TownPage => ({ kind: 'place', id: explorePlaceId(place) as PageId, place });

/** The tab of question 1's saved country: the news row, else an older build's home. */
async function answeredCountry(): Promise<PageId | null> {
    // Unread, a changed answer's tab only goes after the last country.
    const rows = await getAllLocations().catch(() => []);
    const row = rows.find(isNewsRow) ?? rows.find(isOwnCountryRow);
    return row ? `country:${row.countryCode.toUpperCase()}` : null;
}

function report(error: unknown, method: string): void {
    // The error alone: no place or publication goes with it.
    logger.captureException(error, { tags: { component: 'setup-tabs', method } });
}

/** While town tabs are off the town is still kept, for the tab it gets once they are on. */
async function keepTown(before: HomeTown | null, town: ExplorePlace | undefined): Promise<void> {
    if (PLACE_TABS_ENABLED) return;
    if (before && (!town || before.placeId !== explorePlaceId(town))) await removePlacePage(before.placeId);
    if (town) await addPlacePage(town);
}

/** Also un-hides the country: one hidden before would stay hidden. */
async function saveAnswer(code: string, town?: ExplorePlace): Promise<void> {
    const hidden = await getSuppressedScopeIds();
    const isHidden = (c: string) => hidden.includes(`country:${alpha2ToAlpha3(c)}`);
    const rows = await getAllLocations();
    const leftHidden = rows
        .filter(isNewsRow)
        .map((row) => row.countryCode.toUpperCase())
        .filter((c) => c !== code && isHidden(c));
    if (isHidden(code)) {
        const browsed = (await getBrowseCountries()).includes(code);
        await addWorldCountry(code);
        if (!browsed) await removeBrowseCountry(code);
    }
    const before = await readHomeTown();
    await saveOnboardingCountry(code);
    await writeHomeTown(town ?? null);
    // The answer is saved: a town that is not kept is only a missing tab later.
    await keepTown(before, town).catch((error) => report(error, 'keepTown'));
    // A country whose tab was taken off and is now left behind must not stay hidden for good.
    for (const old of leftHidden) {
        await addWorldCountry(old);
        // Not removeBrowseCountry: this one tells the pages.
        await removeWorldCountry(old);
    }
    // An older build's home elsewhere is kept, but it was not asked for here.
    for (const row of rows.filter(isOwnCountryRow)) {
        const old = row.countryCode.toUpperCase();
        if (old !== code) await removeWorldCountry(old);
    }
}

/** × in setup takes back both, as picking set both. A tab that cannot go puts the star back. */
async function removePublication(pub: FollowablePublication): Promise<void> {
    const res = await unfollowPublication(pub);
    try {
        await removePublicationTab(pub.publisherId);
    } catch (error) {
        await res.undo();
        throw error;
    }
}

/** × takes back the news asked from there, never a home an older build wrote: its tab is only hidden. */
async function removeCountry(code: string): Promise<void> {
    const saved = await readHomeTown();
    const town = saved?.countryCode === code ? saved : null;
    for (const row of (await getAllLocations()).filter(isNewsRow)) {
        if (row.countryCode.toUpperCase() !== code) continue;
        await deleteUserLocation(row);
        // Taking an answer back must not block the country for later.
        await setPlaceRemoved(code, null, false);
    }
    if (town) {
        await keepTown(town, undefined);
        await writeHomeTown(null);
    }
    await removeWorldCountry(code);
}

/** `asked`: question 1's country while that question is on screen, so its answer is open there after a relaunch. */
export function useSetupTabs(asked: string | null = null): SetupTabs {
    const { t } = useTranslation();
    const { pages: stored, loaded, countries } = useExplorePages();
    const order = usePageOrderStore((s) => s.stored);
    const [pending, setPending] = useState<readonly Pending[]>([]);
    const [gone, setGone] = useState<readonly PageId[]>([]);
    const [chosen, setChosen] = useState<PageId | null>(null);

    const pages = useMemo(() => {
        const all = new Map<string, ExplorePage>();
        for (const p of stored) all.set(p.id, p);
        for (const { page } of pending) if (!all.has(page.id)) all.set(page.id, page);
        for (const id of gone) all.delete(id);
        return applyPageOrder(order, [...all.keys()]).map((id) => all.get(id)!);
    }, [stored, pending, gone, order]);

    const [savedTown, setSavedTown] = useState<HomeTown | null>();
    // The country question 1 is answered with: the next answer's tab takes its place.
    const answered = useRef<PageId | null>(null);
    useEffect(() => {
        void Promise.all([readHomeTown(), answeredCountry()]).then(([town, country]) => {
            answered.current ??= country;
            setSavedTown(town);
        });
    }, []);
    const homeTown = (code: string): TownPage | undefined =>
        pages.find((p): p is TownPage => p.kind === 'place' && p.id === savedTown?.placeId && p.place.countryCode === code);
    const answer = asked ? (homeTown(asked) ?? pages.find((p) => p.id === `country:${asked}`))?.id : undefined;
    const activeId: PageId = pages.find((p) => p.id === chosen)?.id ?? answer ?? pages[0]?.id ?? 'world';
    // It stays open on the next pages, as a fresh pick does.
    const answerShown = loaded && savedTown !== undefined ? answer : undefined;
    useEffect(() => {
        if (answerShown) setChosen((now) => now ?? answerShown);
    }, [answerShown]);

    // What the callbacks read, so two taps in one tick see each other.
    const ids = useRef<PageId[]>([]);
    const active = useRef<PageId>('world');
    useLayoutEffect(() => {
        ids.current = pages.map((p) => p.id);
        active.current = activeId;
    }, [pages, activeId]);
    // One write at a time: the browse and hidden rows are read, changed and written back.
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const write = (job: () => Promise<void>): Promise<void> => {
        const done = queue.current.then(job);
        queue.current = done.catch(() => {});
        return done;
    };

    // Once the database shows a change, stop standing in for it.
    useEffect(() => {
        const real = new Set<string>(stored.map((p) => p.id));
        setPending((prev) => (prev.some((p) => real.has(p.page.id)) ? prev.filter((p) => !real.has(p.page.id)) : prev));
        setGone((prev) => (prev.some((id) => !real.has(id)) ? prev.filter((id) => real.has(id)) : prev));
    }, [stored]);

    const open = (id: PageId): void => {
        active.current = id;
        setChosen(id);
    };

    /** Shows `added` where they belong, the last of them open, orders them before the data is written, takes the
     *  tabs of the `old` town out, and undoes it all if that fails. */
    const add = async (added: readonly ExplorePage[], home: boolean, save: () => Promise<void>, old: readonly PageId[] = []): Promise<boolean> => {
        const before = usePageOrderStore.getState().stored;
        const wasActive = active.current;
        const fresh = added.map((p) => p.id);
        const out = (id: string) => fresh.includes(id as PageId) || old.includes(id as PageId);
        const isOld = (id: string) => old.includes(id as PageId);
        const shown = ids.current;
        // An added id with no tab now is an old answer's leftover, not a place to go back to.
        const kept = storedOrder().filter((id) => !fresh.includes(id as PageId) || shown.includes(id as PageId));
        let next: string[] = applyPageOrder(kept, [...new Set<string>([...kept, ...shown])]);
        for (const { id, kind } of added) {
            // An answer takes the old one's place: the country the country's, a region or town the old town's
            // in that region, else in that country.
            const area = areaOf(id);
            const instead = !home
                ? null
                : kind === 'country'
                  ? answered.current
                  : (old.find((o) => o.startsWith(area)) ??
                    (id !== area && next.includes(area) ? null : old.find((o) => sameCountry(o, id))));
            const at = instead && !next.includes(id) ? next.indexOf(instead) : -1;
            next = at < 0 ? placeTab(next, id) : [...next.slice(0, at), id, ...next.slice(at)];
        }
        setWorldPageOrder(next.filter((id) => !isOld(id)));
        const mine = usePageOrderStore.getState().stored;
        ids.current = applyPageOrder(mine, [...new Set([...shown, ...fresh])].filter((id) => !isOld(id)));
        setGone((prev) => [...prev.filter((id) => !fresh.includes(id)), ...old]);
        setPending((prev) => [
            ...prev.filter((p) => !out(p.page.id) && !(home && p.home)),
            ...added.map((page) => ({ page, home })),
        ]);
        open(fresh[fresh.length - 1]);
        try {
            await write(save);
            return true;
        } catch (error) {
            report(error, 'add');
            setPending((prev) => prev.filter((p) => !added.includes(p.page)));
            if (old.length) setGone((prev) => prev.filter((id) => !isOld(id)));
            // A later change keeps its order; only these tabs leave it.
            if (usePageOrderStore.getState().stored === mine) setWorldPageOrder(before ?? []);
            else setWorldPageOrder(storedOrder().filter((id) => !fresh.includes(id as PageId) || before?.includes(id)));
            setChosen((now) => (now && fresh.includes(now) ? wasActive : now));
            return false;
        }
    };

    return {
        pages,
        activeId,
        countries,
        loaded: loaded && savedTown !== undefined,
        open,
        homeTown,
        homeTownName: (code) => (!PLACE_TABS_ENABLED && savedTown?.countryCode === code ? savedTown.city : undefined),
        addCountry: (alpha2, { town } = {}) => {
            const code = alpha2.trim().toUpperCase();
            if (!alpha2ToAlpha3(code)) return Promise.resolve(false);
            const region = town ? regionTab(town) : null;
            const added = town && PLACE_TABS_ENABLED ? [...(region ? [region] : []), town].map(placePage) : [];
            const before = savedTown ? homeTown(savedTown.countryCode) : undefined;
            const shown = pages.map((p) => p.id);
            const oldCode = answered.current?.slice('country:'.length);
            const old = shown.filter(
                (id) =>
                    !added.some((p) => p.id === id) &&
                    (id === before?.id ||
                        // The old country's region, unless another town there has a tab.
                        (id === areaOf(id) && id.startsWith(`place:${oldCode}|`) && !shown.some((o) => o !== id && o !== before?.id && o.startsWith(id)))),
            );
            const country = countryTab(code);
            // Shown at once; put back if the answer does not save.
            const shownTown = savedTown;
            const wasAnswered = answered.current;
            setSavedTown(town ? { placeId: explorePlaceId(town), countryCode: code, city: town.city, statement: '' } : null);
            const adding = add(
                [country, ...added],
                true,
                async () => {
                    const written: PageId[] = [];
                    try {
                        // The places first: if the country then fails they come out again, and the two never disagree.
                        const had = (await getBrowsePlaces()).map(explorePlaceId);
                        for (const { id, place } of added) {
                            await addPlacePage(place);
                            if (!had.includes(id)) written.push(id);
                        }
                        await saveAnswer(code, town);
                    } catch (error) {
                        for (const id of written) await removePlacePage(id);
                        throw error;
                    }
                    // The answer is saved: an old place that will not go is only a spare tab.
                    for (const id of old) await removePlacePage(id).catch((error) => report(error, 'add'));
                },
                old,
            );
            // The order is written by now; another answer in the same tick replaces this one.
            answered.current = country.id;
            return adding.then((saved) => {
                if (!saved) {
                    setSavedTown(shownTown);
                    if (answered.current === country.id) answered.current = wasAnswered;
                }
                return saved;
            });
        },
        addPublication: async (pub) => {
            const id = publicationPageId(pub.publisherId);
            // One already there only opens.
            const saved = await add([{ kind: 'publication', id, pub }], false, async () => {
                await followWithTab(pub);
            });
            if (!saved) toastManager.showInfo(t('you.sources.saveError'));
            return saved;
        },
        remove: async (id) => {
            const at = ids.current.indexOf(id);
            const page = pages.find((p) => p.id === id);
            if (id === 'world' || at < 0 || !page) return;
            const before = usePageOrderStore.getState().stored;
            const wasActive = active.current;
            const code = page.kind === 'place' ? page.place.countryCode : id.slice('country:'.length);
            const town = homeTown(code);
            // × on the home town after its country's: nothing shows the answer now, so it is taken back.
            const answerGone = page.kind === 'place' && town?.id === id && !ids.current.includes(`country:${code}`);
            const rest = ids.current.filter((other) => other !== id);
            const next = [rest[at], rest[at - 1]].find((other) => other && other !== 'world') ?? 'world';
            ids.current = rest;
            if (wasActive === id) open(next);
            setGone((prev) => [...prev, id]);
            setPending((prev) => prev.filter((p) => p.page.id !== id));
            setWorldPageOrder(storedOrder().filter((other) => other !== id));
            try {
                await write(async () => {
                    if (page.kind === 'publication') await removePublication(page.pub);
                    else if (page.kind === 'place') {
                        await removePlacePage(id);
                        if (!answerGone) {
                            // The answer is the country alone once its town has no tab.
                            if (town?.id === id) {
                                await writeHomeTown(null);
                                setSavedTown(null);
                            }
                            return;
                        }
                        // Unhides it first, so no block on the country is left behind.
                        await addWorldCountry(code);
                        await removeCountry(code);
                    }
                    // Its town still has a tab: the country's goes, the answer stays.
                    else if (town) await removeWorldCountry(code);
                    else await removeCountry(code);
                });
            } catch (error) {
                report(error, 'remove');
                setGone((prev) => prev.filter((other) => other !== id));
                setWorldPageOrder(before ?? []);
                if (wasActive === id) open(id);
                toastManager.showInfo(t('errors.somethingWentWrong'));
            }
        },
    };
}
