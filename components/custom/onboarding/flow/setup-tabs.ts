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
import { addBrowseCountry, getBrowseCountries, removeBrowseCountry } from '@/lib/explore/browse-countries';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { addWorldCountry, deriveWorldPages, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
import { isCountryRow } from '@/lib/onboarding-data/progress';
import { toastManager } from '@/lib/toast-manager';

import { saveOnboardingCountry } from './deps';

/** Setup shows no town tabs: it neither lists nor removes one. */
export type SetupPage = Exclude<ExplorePage, { readonly kind: 'place' }>;

export interface SetupTabs {
    /** Display order, World last. */
    readonly pages: readonly SetupPage[];
    readonly activeId: PageId;
    /** Alpha-3 Places, for the lists, as WorldPages passes them. */
    readonly countries: readonly string[];
    readonly loaded: boolean;
    open(id: PageId): void;
    /** False: not saved. */
    addCountry(alpha2: string, opts: { home: boolean }): Promise<boolean>;
    addPublication(pub: FollowablePublication): Promise<boolean>;
    remove(id: PageId): Promise<void>;
}

interface Pending {
    readonly page: SetupPage;
    readonly home: boolean;
}

/** The tab of a country not yet read back from the database. */
function countryTab(code: string): SetupPage {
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

/** Also un-hides the country: one hidden before would stay hidden. */
async function saveHome(code: string): Promise<void> {
    if ((await getSuppressedScopeIds()).includes(`country:${alpha2ToAlpha3(code)}`)) {
        const browsed = (await getBrowseCountries()).includes(code);
        await addWorldCountry(code);
        if (!browsed) await removeBrowseCountry(code);
    }
    await saveOnboardingCountry(code);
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

async function removeCountry(code: string): Promise<void> {
    for (const row of (await getAllLocations()).filter(isCountryRow)) {
        if (row.countryCode.toUpperCase() !== code) continue;
        await deleteUserLocation(row);
        // Taking an answer back must not block the country for later.
        await setPlaceRemoved(code, null, false);
    }
    await removeWorldCountry(code);
}

export function useSetupTabs(_homeCountry: string | null): SetupTabs {
    const { t } = useTranslation();
    const { pages: stored, loaded, countries } = useExplorePages();
    const order = usePageOrderStore((s) => s.stored);
    const [pending, setPending] = useState<readonly Pending[]>([]);
    const [gone, setGone] = useState<readonly PageId[]>([]);
    const [chosen, setChosen] = useState<PageId | null>(null);

    const pages = useMemo(() => {
        const all = new Map<string, SetupPage>();
        for (const p of stored) if (p.kind !== 'place') all.set(p.id, p);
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

    /** Shows `page` first and open, orders it before its data is written, and undoes both if that fails. */
    const add = async (page: SetupPage, home: boolean, save: () => Promise<void>): Promise<boolean> => {
        const before = usePageOrderStore.getState().stored;
        const wasActive = active.current;
        const others = [...new Set([...storedOrder(), ...ids.current])].filter((id) => id !== page.id && id !== 'world');
        setWorldPageOrder([page.id, ...others, 'world']);
        const mine = usePageOrderStore.getState().stored;
        ids.current = [page.id, ...ids.current.filter((id) => id !== page.id)];
        setGone((prev) => prev.filter((id) => id !== page.id));
        setPending((prev) => [...prev.filter((p) => p.page.id !== page.id && !(home && p.home)), { page, home }]);
        open(page.id);
        try {
            await write(save);
            return true;
        } catch (error) {
            report(error, 'add');
            setPending((prev) => prev.filter((p) => p.page !== page));
            // A later change keeps its order; only this tab leaves it.
            if (usePageOrderStore.getState().stored === mine) setWorldPageOrder(before ?? []);
            else if (!before?.includes(page.id)) setWorldPageOrder(storedOrder().filter((id) => id !== page.id));
            setChosen((now) => (now === page.id ? wasActive : now));
            return false;
        }
    };

    return {
        pages,
        activeId,
        countries,
        loaded,
        open,
        addCountry: (alpha2, { home }) => {
            const code = alpha2.trim().toUpperCase();
            if (!alpha2ToAlpha3(code)) return Promise.resolve(false);
            return add(countryTab(code), home, () => (home ? saveHome(code) : addBrowseCountry(code).then(() => addWorldCountry(code))));
        },
        addPublication: async (pub) => {
            const id = publicationPageId(pub.publisherId);
            // One already there only moves to the front.
            const saved = await add({ kind: 'publication', id, pub }, false, async () => {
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
                    else await removeCountry(id.slice('country:'.length));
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
