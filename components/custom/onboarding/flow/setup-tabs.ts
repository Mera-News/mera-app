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
import { addPlacePage, removePlacePage } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { addWorldCountry, deriveWorldPages, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
import { PLACE_TABS_ENABLED } from '@/lib/config/feature-gates';
import { isNewsRow, isOwnCountryRow } from '@/lib/algorithms/place-order';
import { readHomeTown, writeHomeTown, type HomeTown } from '@/lib/subscription/ensure-country-fact';
import { toastManager } from '@/lib/toast-manager';

import { saveOnboardingCountry } from './deps';

type TownPage = Extract<ExplorePage, { readonly kind: 'place' }>;

export interface SetupTabs {
    /** Display order, World last. */
    readonly pages: readonly ExplorePage[];
    readonly activeId: PageId;
    /** Alpha-3 Places, for the lists, as WorldPages passes them. */
    readonly countries: readonly string[];
    readonly loaded: boolean;
    open(id: PageId): void;
    /** Question 1's answer; false: not saved. A `town` gets its own tab before its country's, and both
     *  replace the old answer. */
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

export function useSetupTabs(): SetupTabs {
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
        const rank = (id: string) => {
            if (id === 'world') return Number.MAX_SAFE_INTEGER;
            const at = order?.indexOf(id) ?? -1;
            return at < 0 ? Number.MAX_SAFE_INTEGER - 1 : at;
        };
        return [...all.values()].sort((a, b) => rank(a.id) - rank(b.id));
    }, [stored, pending, gone, order]);

    const activeId: PageId = pages.find((p) => p.id === chosen)?.id ?? pages[0]?.id ?? 'world';

    const [savedTown, setSavedTown] = useState<HomeTown | null>();
    useEffect(() => {
        void readHomeTown().then(setSavedTown);
    }, []);
    const homeTown = (code: string): TownPage | undefined =>
        pages.find((p): p is TownPage => p.kind === 'place' && p.id === savedTown?.placeId && p.place.countryCode === code);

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

    // Rows from the old setup: World goes last, here only. Explore keeps showing what is stored.
    useEffect(() => {
        if (!loaded || pages.length < 2) return;
        const shown = pages.map((p) => p.id as string);
        if (order?.[order.length - 1] === 'world' && shown.every((id) => order.includes(id))) return;
        setWorldPageOrder([...[...(order ?? []), ...shown].filter((id) => id !== 'world'), 'world']);
    }, [loaded, pages, order]);

    const open = (id: PageId): void => {
        active.current = id;
        setChosen(id);
    };

    /** Shows `added` first, the first of them open, orders them before the data is written, takes `old` out, and
     *  undoes it all if that fails. */
    const add = async (added: readonly ExplorePage[], home: boolean, save: () => Promise<void>, old?: PageId): Promise<boolean> => {
        const before = usePageOrderStore.getState().stored;
        const wasActive = active.current;
        const first = added.map((p) => p.id);
        const out = (id: string) => first.includes(id as PageId) || id === old;
        const others = [...new Set([...storedOrder(), ...ids.current])].filter((id) => !out(id) && id !== 'world');
        setWorldPageOrder([...first, ...others, 'world']);
        const mine = usePageOrderStore.getState().stored;
        ids.current = [...first, ...ids.current.filter((id) => !out(id))];
        setGone((prev) => [...prev.filter((id) => !first.includes(id)), ...(old ? [old] : [])]);
        setPending((prev) => [
            ...prev.filter((p) => !out(p.page.id) && !(home && p.home)),
            ...added.map((page) => ({ page, home })),
        ]);
        open(first[0]);
        try {
            await write(save);
            return true;
        } catch (error) {
            report(error, 'add');
            setPending((prev) => prev.filter((p) => !added.includes(p.page)));
            if (old) setGone((prev) => prev.filter((id) => id !== old));
            // A later change keeps its order; only these tabs leave it.
            if (usePageOrderStore.getState().stored === mine) setWorldPageOrder(before ?? []);
            else setWorldPageOrder(storedOrder().filter((id) => !first.includes(id as PageId) || before?.includes(id)));
            setChosen((now) => (now && first.includes(now) ? wasActive : now));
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
            const townPage: TownPage | null =
                town && PLACE_TABS_ENABLED ? { kind: 'place', id: explorePlaceId(town) as PageId, place: town } : null;
            const before = savedTown ? homeTown(savedTown.countryCode)?.id : undefined;
            const old = before !== townPage?.id ? before : undefined;
            const country = countryTab(code);
            // Shown at once; put back if the answer does not save.
            const shownTown = savedTown;
            setSavedTown(town ? { placeId: explorePlaceId(town), countryCode: code, city: town.city, statement: '' } : null);
            return add(
                townPage ? [townPage, country] : [country],
                true,
                async () => {
                    let added: PageId | null = null;
                    try {
                        // The town first: if the country then fails it comes out again, and the two never disagree.
                        if (town && townPage) {
                            const had = (await getBrowsePlaces()).some((p) => explorePlaceId(p) === townPage.id);
                            await addPlacePage(town);
                            if (!had) added = townPage.id;
                        }
                        await saveAnswer(code, town);
                    } catch (error) {
                        if (added) await removePlacePage(added);
                        throw error;
                    }
                    // The answer is saved: an old town that will not go is only a spare tab.
                    if (old) await removePlacePage(old).catch((error) => report(error, 'add'));
                },
                old,
            ).then((saved) => {
                if (!saved) setSavedTown(shownTown);
                return saved;
            });
        },
        addPublication: async (pub) => {
            const id = publicationPageId(pub.publisherId);
            // One already there only moves to the front.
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
