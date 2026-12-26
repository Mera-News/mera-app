// Explore's pages: World and the country pages (useWorldPages, countries only, so the Feed shortcuts and
// onboarding keep reading it unchanged) plus one `place:` page per town tab (lib/explore/place-pages) and one `pub:<newsPublisherId>` page per publication TAB
// (lib/explore/publication-tabs, its own list: a star does not make a tab). The stored `nav_order_world` row
// orders the union; a tab added since the order was saved goes after the last of its kind (`placeTab`).
import { useMemo, useRef } from 'react';

import { publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import { useAdjustedSources, type TaggedPublication } from '@/components/custom/publication-preferences/use-adjusted-sources';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { usePublicationTabs } from '@/lib/explore/publication-tabs';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { usePlacePages } from '@/lib/explore/place-pages';
import { useWorldPages, type WorldPage } from '@/lib/explore/world-pages';
import { applyPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';

export type ExplorePage =
    | { readonly kind: 'world' | 'country'; readonly id: PageId; readonly world: WorldPage }
    | { readonly kind: 'place'; readonly id: PageId; readonly place: ExplorePlace }
    | { readonly kind: 'publication'; readonly id: PageId; readonly pub: FollowablePublication };

/** Muted publications, by publisher id and by every name, so the sheet never suggests one. */
export function mutedPublications(tagged: readonly TaggedPublication[]): Set<string> {
    const out = new Set<string>();
    for (const p of tagged) {
        if (p.kind !== 'mute') continue;
        if (p.publisherId) out.add(p.publisherId);
        for (const n of p.names) out.add(normalizePrefName(n));
    }
    return out;
}

/** Pure. `worldPages` come already ordered; towns then pubs join after them, then the stored order applies over all. */
export function deriveExplorePages(
    worldPages: readonly WorldPage[],
    tabs: readonly FollowablePublication[],
    storedOrder: readonly string[] | null | undefined,
    places: readonly ExplorePlace[] = [],
): ExplorePage[] {
    const all: ExplorePage[] = [
        ...worldPages.map((w) => ({ kind: w.id === 'world' ? ('world' as const) : ('country' as const), id: w.id, world: w })),
        ...places.map((place) => ({ kind: 'place' as const, id: explorePlaceId(place) as PageId, place })),
        ...tabs.map((pub) => ({ kind: 'publication' as const, id: publicationPageId(pub.publisherId), pub })),
    ];
    const byId = new Map(all.map((p) => [p.id as string, p]));
    return applyPageOrder(storedOrder, all.map((p) => p.id)).map((id) => byId.get(id)!);
}

/** Equal re-reads return the SAME array (every page panel's memo and Search's scroll restore depend on it). */
export function useExplorePages(): {
    pages: ExplorePage[];
    loaded: boolean;
    countries: readonly string[];
    tabs: readonly FollowablePublication[];
    places: readonly ExplorePlace[];
    muted: ReadonlySet<string>;
} {
    const { pages: worldPages, loaded, countries } = useWorldPages();
    const storedPlaces = usePlacePages();
    const places = useMemo(() => storedPlaces ?? [], [storedPlaces]);
    // Null until the row is first read: not loaded, never "no tabs".
    const storedTabs = usePublicationTabs();
    const { publications } = useAdjustedSources();
    const stored = usePageOrderStore((s) => s.stored);
    const tabs = useMemo(() => storedTabs ?? [], [storedTabs]);
    const muted = useMemo(() => mutedPublications(publications), [publications]);
    const last = useRef<{ key: string; pages: ExplorePage[] } | null>(null);
    const pages = useMemo(() => {
        const next = deriveExplorePages(worldPages, tabs, stored, places);
        const key = JSON.stringify(next);
        if (last.current?.key === key) return last.current.pages;
        last.current = { key, pages: next };
        return next;
    }, [worldPages, tabs, stored, places]);
    return { pages, loaded: loaded && storedTabs !== null && storedPlaces !== null, countries, tabs, places, muted };
}
