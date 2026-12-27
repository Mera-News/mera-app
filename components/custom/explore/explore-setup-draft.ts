// The Explore setup sheet's draft, as pure functions (owner: nothing saves before Done or a publication's +; closing the sheet
// drops the draft). The draft is the page list as it will be, in order; Done diffs it against the list the
// sheet opened with: countries, towns and publication tabs gone are removed, new ones
// are added, then the order is saved. So a page removed and added back in one draft writes nothing. Tabs
// only: a star is never touched here. World is reorderable, never removed.
import { countryPageId, publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { regionTab } from '@/lib/explore/place-pages';
import { moveItem, placeTab } from '@/lib/navigation/page-order';

export type DraftPage =
    | { readonly kind: 'world'; readonly id: 'world'; readonly label: string }
    | { readonly kind: 'country'; readonly id: PageId; readonly label: string; readonly alpha2: string }
    | { readonly kind: 'place'; readonly id: PageId; readonly label: string; readonly place: ExplorePlace }
    | { readonly kind: 'publication'; readonly id: PageId; readonly label: string; readonly pub: FollowablePublication };

export interface ExploreDraft {
    readonly initial: readonly DraftPage[];
    /** The pages as they will be, in order. The first is where Explore opens. */
    readonly pages: readonly DraftPage[];
    /** The tab added last: the one that opens after the commit. */
    readonly added?: PageId;
}

export function initialDraft(pages: readonly DraftPage[]): ExploreDraft {
    return { initial: pages, pages };
}

export function reorder(d: ExploreDraft, from: number, to: number): ExploreDraft {
    return { ...d, pages: moveItem(d.pages, from, to) };
}

export function removePage(d: ExploreDraft, id: PageId): ExploreDraft {
    if (id === 'world') return d;
    return { ...d, pages: d.pages.filter((p) => p.id !== id) };
}

/** A new page where `placeTab` puts it; one already there stays. */
function withPage(d: ExploreDraft, page: DraftPage): ExploreDraft {
    if (d.pages.some((p) => p.id === page.id)) return d;
    const at = placeTab(d.pages.map((p) => p.id), page.id).indexOf(page.id);
    return { ...d, added: page.id, pages: [...d.pages.slice(0, at), page, ...d.pages.slice(at)] };
}

export function addCountry(d: ExploreDraft, alpha2: string, label: string): ExploreDraft {
    return withPage(d, { kind: 'country', id: countryPageId(alpha2), label, alpha2: alpha2.toUpperCase() });
}

/** A town, and before it the country and the region it lies in. */
export function addPlace(d: ExploreDraft, town: ExplorePlace, countryName: string): ExploreDraft {
    const region = regionTab(town);
    return [...(region ? [region] : []), town].reduce(
        (draft, place) => withPage(draft, { kind: 'place', id: explorePlaceId(place) as PageId, label: place.city || place.region!, place }),
        addCountry(d, town.countryCode, countryName),
    );
}

export function addTab(d: ExploreDraft, pub: FollowablePublication, label: string): ExploreDraft {
    return withPage(d, { kind: 'publication', id: publicationPageId(pub.publisherId), label, pub });
}

export interface ExploreCommitPorts {
    readonly removeCountry: (alpha2: string) => Promise<void>;
    readonly addCountry: (alpha2: string) => Promise<void>;
    readonly removePlace: (id: string) => Promise<void>;
    readonly addPlace: (place: ExplorePlace) => Promise<void>;
    readonly addTab: (pub: FollowablePublication) => Promise<unknown>;
    readonly removeTab: (publisherId: string) => Promise<unknown>;
    readonly saveOrder: (ids: readonly string[]) => void;
}

export interface ExploreCommitResult {
    /** Writes that failed. */
    readonly failed: number;
}

/** Done: removals, adds, then the order. One failure never stops the rest. */
export async function commitExploreDraft(d: ExploreDraft, ports: ExploreCommitPorts): Promise<ExploreCommitResult> {
    const before = new Set(d.initial.map((p) => p.id));
    const after = new Set(d.pages.map((p) => p.id));
    let failed = 0;
    const attempt = async (write: () => Promise<unknown>): Promise<void> => {
        try {
            await write();
        } catch {
            failed += 1;
        }
    };
    const gone = d.initial.filter((p) => !after.has(p.id));
    for (const p of gone) if (p.kind === 'country') await attempt(() => ports.removeCountry(p.alpha2));
    for (const p of gone) if (p.kind === 'place') await attempt(() => ports.removePlace(p.id));
    for (const p of gone) if (p.kind === 'publication') await attempt(() => ports.removeTab(p.pub.publisherId));
    const added = d.pages.filter((p) => !before.has(p.id));
    for (const p of added) if (p.kind === 'country') await attempt(() => ports.addCountry(p.alpha2));
    for (const p of added) if (p.kind === 'place') await attempt(() => ports.addPlace(p.place));
    for (const p of added) if (p.kind === 'publication') await attempt(() => ports.addTab(p.pub));
    ports.saveOrder(d.pages.map((p) => p.id));
    return { failed };
}

/** `ids` with the stored town tabs they lack, each after the page it followed: with town tabs off the
 *  draft holds none, and Done must not forget where they were. */
export function withStoredTowns(stored: readonly string[], ids: readonly string[]): string[] {
    const out = [...ids];
    stored.forEach((id, i) => {
        if (!id.startsWith('place:') || out.includes(id)) return;
        const before = stored.slice(0, i).reverse().find((other) => out.includes(other));
        out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
    });
    return out;
}

/** True when Done would write something. */
export function draftChanged(d: ExploreDraft): boolean {
    return d.initial.map((p) => p.id).join('\n') !== d.pages.map((p) => p.id).join('\n');
}
