// Explore's pages: World and the country pages (useWorldPages, countries only, so the Feed shortcuts and
// onboarding keep reading it unchanged) plus one `place:` page per town tab (lib/explore/place-pages) and one `pub:<newsPublisherId>` page per publication TAB
// (lib/explore/publication-tabs, its own list: a star does not make a tab). The stored `nav_order_world` row
// orders the union; a tab added since the order was saved goes after the last of its kind (`placeTab`). Favourite
// publications (Preferred or Subscribed) are then read before the other publication tabs (owner).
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

function idsAndNames(tagged: readonly TaggedPublication[]): Set<string> {
    const out = new Set<string>();
    for (const p of tagged) {
        if (p.publisherId) out.add(p.publisherId);
        for (const n of p.names) out.add(normalizePrefName(n));
    }
    return out;
}

/** Muted publications, by publisher id and by every name, so the sheet never suggests one. */
export const mutedPublications = (tagged: readonly TaggedPublication[]) => idsAndNames(tagged.filter((p) => p.kind === 'mute'));

/** Preferred or Subscribed, by publisher id and by every name. */
export const favouritePublications = (tagged: readonly TaggedPublication[]) => idsAndNames(tagged.filter((p) => p.kind === 'boost' || p.subscribed));

/** Pure. `worldPages` come already ordered; towns then pubs join after them, then the stored order applies over all. */
export function deriveExplorePages(
    worldPages: readonly WorldPage[],
    tabs: readonly FollowablePublication[],
    storedOrder: readonly string[] | null | undefined,
    places: readonly ExplorePlace[] = [],
    favourites: ReadonlySet<string> = new Set(),
): ExplorePage[] {
    const all: ExplorePage[] = [
        ...worldPages.map((w) => ({ kind: w.id === 'world' ? ('world' as const) : ('country' as const), id: w.id, world: w })),
        ...places.map((place) => ({ kind: 'place' as const, id: explorePlaceId(place) as PageId, place })),
        ...tabs.map((pub) => ({ kind: 'publication' as const, id: publicationPageId(pub.publisherId), pub })),
    ];
    const byId = new Map(all.map((p) => [p.id as string, p]));
    const ordered = applyPageOrder(storedOrder, all.map((p) => p.id)).map((id) => byId.get(id)!);
    const isFavourite = ({ publisherId, rawName, sourceNames }: FollowablePublication) =>
        favourites.has(publisherId) || [rawName, ...(sourceNames ?? [])].some((n) => favourites.has(normalizePrefName(n)));
    // Favourites first, in the publication tabs' own slots and each group in the reader's order. Nothing is written.
    const pubs = ordered.filter((p) => p.kind === 'publication');
    const sorted = [...pubs.filter((p) => isFavourite(p.pub)), ...pubs.filter((p) => !isFavourite(p.pub))].values();
    return ordered.map((p) => (p.kind === 'publication' ? sorted.next().value! : p));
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
    const { publications, isLoading } = useAdjustedSources();
    const stored = usePageOrderStore((s) => s.stored);
    const tabs = useMemo(() => storedTabs ?? [], [storedTabs]);
    const muted = useMemo(() => mutedPublications(publications), [publications]);
    const favourites = useMemo(() => favouritePublications(publications), [publications]);
    const last = useRef<{ key: string; pages: ExplorePage[] } | null>(null);
    const pages = useMemo(() => {
        const next = deriveExplorePages(worldPages, tabs, stored, places, favourites);
        const key = JSON.stringify(next);
        if (last.current?.key === key) return last.current.pages;
        last.current = { key, pages: next };
        return next;
    }, [worldPages, tabs, stored, places, favourites]);
    // The stars too: a first page drawn before them would not be the first favourite.
    return { pages, loaded: loaded && !isLoading && storedTabs !== null && storedPlaces !== null, countries, tabs, places, muted };
}
