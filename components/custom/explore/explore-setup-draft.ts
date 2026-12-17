// The Explore setup sheet's draft, as pure functions (owner: nothing saves before Done; closing the sheet
// drops the draft). The draft is the page list as it will be, in order; Done diffs it against the list the
// sheet opened with: countries gone are removed, publications gone are unfollowed, new countries are
// added, new publications are followed, then the order is saved. So a country removed and added back, or
// a publication followed and unfollowed, in one draft writes nothing. World is reorderable, never removed.
import { countryPageId, publicationPageId, type PageId } from '@/components/custom/nav/page-registry';
import type { SetSourcePrefResult } from '@/lib/database/services/publication-pref-ui-actions';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';

export type DraftPage =
    | { readonly kind: 'world'; readonly id: 'world'; readonly label: string }
    | { readonly kind: 'country'; readonly id: PageId; readonly label: string; readonly alpha2: string }
    | { readonly kind: 'publication'; readonly id: PageId; readonly label: string; readonly pub: FollowablePublication };

export interface ExploreDraft {
    readonly initial: readonly DraftPage[];
    /** The pages as they will be, in order. The first is where Explore opens. */
    readonly pages: readonly DraftPage[];
    /** Followed publications with no page (no chip) that the reader unstarred in the search. */
    readonly unfollowOnly: ReadonlyMap<string, FollowablePublication>;
}

export function initialDraft(pages: readonly DraftPage[]): ExploreDraft {
    return { initial: pages, pages, unfollowOnly: new Map() };
}

/** Move the item at `from` to position `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
    if (from === to || from < 0 || from >= list.length) return [...list];
    const out = [...list];
    const [item] = out.splice(from, 1);
    out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
    return out;
}

export function reorder(d: ExploreDraft, from: number, to: number): ExploreDraft {
    return { ...d, pages: moveItem(d.pages, from, to) };
}

export function removePage(d: ExploreDraft, id: PageId): ExploreDraft {
    if (id === 'world') return d;
    return { ...d, pages: d.pages.filter((p) => p.id !== id) };
}

export function addCountry(d: ExploreDraft, alpha2: string, label: string): ExploreDraft {
    const id = countryPageId(alpha2);
    if (d.pages.some((p) => p.id === id)) return d;
    return { ...d, pages: [...d.pages, { kind: 'country', id, label, alpha2: alpha2.toUpperCase() }] };
}

/** A publication's star in the draft: lit means a page in the list, or followed with no page. Undefined: the
 *  draft has not touched it, so the stored state shows. */
export function draftFollows(d: ExploreDraft, publisherId: string): boolean | undefined {
    const id = publicationPageId(publisherId);
    if (d.pages.some((p) => p.id === id)) return true;
    if (d.initial.some((p) => p.id === id) || d.unfollowOnly.has(publisherId)) return false;
    return undefined;
}

/** The star tapped while it showed `starredNow`. */
export function toggleFollow(d: ExploreDraft, pub: FollowablePublication, label: string, starredNow: boolean): ExploreDraft {
    const id = publicationPageId(pub.publisherId);
    if (starredNow) {
        if (d.pages.some((p) => p.id === id)) return removePage(d, id);
        return { ...d, unfollowOnly: new Map(d.unfollowOnly).set(pub.publisherId, pub) };
    }
    if (d.unfollowOnly.has(pub.publisherId)) {
        const next = new Map(d.unfollowOnly);
        next.delete(pub.publisherId);
        return { ...d, unfollowOnly: next };
    }
    return { ...d, pages: [...d.pages, { kind: 'publication', id, label, pub }] };
}

export interface ExploreCommitPorts {
    readonly removeCountry: (alpha2: string) => Promise<void>;
    readonly addCountry: (alpha2: string) => Promise<void>;
    readonly follow: (pub: FollowablePublication) => Promise<unknown>;
    readonly unfollow: (pub: FollowablePublication) => Promise<unknown>;
    readonly saveOrder: (ids: readonly string[]) => void;
}

export interface ExploreCommitResult {
    /** Publications newly followed, in the order they were added (the subscribe question asks about each). */
    readonly followed: readonly { readonly pub: FollowablePublication; readonly label: string; readonly pref?: SetSourcePrefResult }[];
    /** Writes that failed (a publication's names could not be had). */
    readonly failed: number;
}

/** Done: removals, unfollows, country adds, follows, then the order. One failure never stops the rest. */
export async function commitExploreDraft(d: ExploreDraft, ports: ExploreCommitPorts): Promise<ExploreCommitResult> {
    const before = new Set(d.initial.map((p) => p.id));
    const after = new Set(d.pages.map((p) => p.id));
    let failed = 0;
    const attempt = async (write: () => Promise<unknown>): Promise<{ ok: boolean; value?: unknown }> => {
        try {
            return { ok: true, value: await write() };
        } catch {
            failed += 1;
            return { ok: false };
        }
    };
    const gone = d.initial.filter((p) => !after.has(p.id));
    for (const p of gone) if (p.kind === 'country') await attempt(() => ports.removeCountry(p.alpha2));
    for (const p of gone) if (p.kind === 'publication') await attempt(() => ports.unfollow(p.pub));
    for (const pub of d.unfollowOnly.values()) await attempt(() => ports.unfollow(pub));
    const added = d.pages.filter((p) => !before.has(p.id));
    for (const p of added) if (p.kind === 'country') await attempt(() => ports.addCountry(p.alpha2));
    const followed: { pub: FollowablePublication; label: string; pref?: SetSourcePrefResult }[] = [];
    for (const p of added) {
        if (p.kind !== 'publication') continue;
        const r = await attempt(() => ports.follow(p.pub));
        if (r.ok) followed.push({ pub: p.pub, label: p.label, pref: r.value as SetSourcePrefResult | undefined });
    }
    ports.saveOrder(d.pages.map((p) => p.id));
    return { followed, failed };
}

/** True when Done would write something. */
export function draftChanged(d: ExploreDraft): boolean {
    return d.unfollowOnly.size > 0 || d.initial.map((p) => p.id).join('\n') !== d.pages.map((p) => p.id).join('\n');
}
