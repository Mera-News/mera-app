// Explore's pages: World and the country pages (useWorldPages, countries only, so the Feed shortcuts and
// onboarding keep reading it unchanged) plus one `pub:<newsPublisherId>` page per FOLLOWED publication
// (followed is Preferred; Subscribed implies Preferred). The stored `nav_order_world` row orders the union;
// a publication followed since the order was saved is appended after the countries.
// shortcut: a followed publication whose publisher id this phone does not know (a preference row stores
// names only) gets no chip until the id is known; the sheet always follows by id, so new follows are fine.
import { useMemo, useRef } from 'react';

import { publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import { useAdjustedSources, type TaggedPublication } from '@/components/custom/publication-preferences/use-adjusted-sources';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { useWorldPages, type WorldPage } from '@/lib/explore/world-pages';
import { applyPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';

export type ExplorePage =
    | { readonly kind: 'world' | 'country'; readonly id: PageId; readonly world: WorldPage }
    | { readonly kind: 'publication'; readonly id: PageId; readonly pub: FollowablePublication };

/** Followed: a boost of its own, or Subscribed. A mute, a stored Fewer or a country's star is not. */
export function followedPublications(tagged: readonly TaggedPublication[]): FollowablePublication[] {
    return tagged
        .filter((p) => (p.kind === 'boost' || p.subscribed) && !!p.publisherId)
        .map((p) => ({ publisherId: p.publisherId!, rawName: p.displayName, countryCode: p.countryCode, sourceNames: p.names }));
}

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

/** Pure. `worldPages` come already ordered; pubs join after them, then the stored order applies over all. */
export function deriveExplorePages(
    worldPages: readonly WorldPage[],
    followed: readonly FollowablePublication[],
    storedOrder: readonly string[] | null | undefined,
): ExplorePage[] {
    const all: ExplorePage[] = [
        ...worldPages.map((w) => ({ kind: w.id === 'world' ? ('world' as const) : ('country' as const), id: w.id, world: w })),
        ...followed.map((pub) => ({ kind: 'publication' as const, id: publicationPageId(pub.publisherId), pub })),
    ];
    const byId = new Map(all.map((p) => [p.id as string, p]));
    return applyPageOrder(storedOrder, all.map((p) => p.id)).map((id) => byId.get(id)!);
}

/** Equal re-reads return the SAME array (every page panel's memo and Search's scroll restore depend on it). */
export function useExplorePages(): {
    pages: ExplorePage[];
    loaded: boolean;
    countries: readonly string[];
    followed: readonly FollowablePublication[];
    muted: ReadonlySet<string>;
} {
    const { pages: worldPages, loaded, countries } = useWorldPages();
    const { publications } = useAdjustedSources();
    const stored = usePageOrderStore((s) => s.stored);
    const followed = useMemo(() => followedPublications(publications), [publications]);
    const muted = useMemo(() => mutedPublications(publications), [publications]);
    const last = useRef<{ key: string; pages: ExplorePage[] } | null>(null);
    const pages = useMemo(() => {
        const next = deriveExplorePages(worldPages, followed, stored);
        const key = JSON.stringify(next);
        if (last.current?.key === key) return last.current.pages;
        last.current = { key, pages: next };
        return next;
    }, [worldPages, followed, stored]);
    return { pages, loaded, countries, followed, muted };
}
