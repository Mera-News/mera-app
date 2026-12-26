// Starring a publication (owner): followed IS Preferred, and Subscribed always counts as followed
// (Subscribed implies Preferred). The star is for the Feed; Explore's tab is a list of its own
// (lib/explore/publication-tabs). `followPublication` / `unfollowPublication` change the star only,
// an Explore chip's × changes the tab only, and setup and an add link set both.
//  - follow: a boost under EVERY name the publication is known by (fetched first: a write under part
//    of its names reaches part of its news, so a failed fetch refuses the write by throwing).
//  - unfollow: clears those boosts AND cancels an active subscription; its `undo` restores both. The
//    undo is compare-and-set: a newer change to the preference refuses the whole undo.
// Database services are required at call time: Explore's shell suites must not load SQLite.
import type { TFunction } from 'i18next';

import type { ExplorePlace } from '@/lib/explore/browse-places';
import type { SetSourcePrefResult, SourcePrefUiLevel } from '@/lib/database/services/publication-pref-ui-actions';
import type { WorldPageId } from '@/lib/explore/world-pages';
import { setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

export interface FollowablePublication {
    readonly publisherId: string;
    /** The RAW name (a source or the publisher name), never the display form. */
    readonly rawName: string;
    /** Alpha-3. */
    readonly countryCode?: string | null;
    /** The full source set when the caller has it. */
    readonly sourceNames?: readonly string[];
}

export interface UnfollowResult {
    readonly applied: boolean;
    /** Restores the boosts and the cancelled subscription. False when a newer change refused it. */
    readonly undo: () => Promise<boolean>;
}

const prefActions = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/database/services/publication-pref-ui-actions') as typeof import('@/lib/database/services/publication-pref-ui-actions');
const subscriptions = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/database/services/user-publication-subscription-service') as typeof import('@/lib/database/services/user-publication-subscription-service');
const sourceNames = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/database/services/publisher-source-names') as typeof import('@/lib/database/services/publisher-source-names');

/** The one predicate: a publication is followed when it is Preferred or Subscribed. */
export function isFollowed(level: SourcePrefUiLevel, subscribed: boolean): boolean {
    return level === 'prioritised' || subscribed;
}

const tabs = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/explore/publication-tabs') as typeof import('@/lib/explore/publication-tabs');

const placeTabs = () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/lib/explore/place-pages') as typeof import('@/lib/explore/place-pages');

function allNames(pub: FollowablePublication): Promise<string[]> {
    return sourceNames().fetchPublicationPrefNames({ publisherId: pub.publisherId, publisherName: pub.rawName, sourceNames: pub.sourceNames });
}

/** Preferred under every name. Throws when the names cannot be had. */
export async function followPublication(pub: FollowablePublication): Promise<SetSourcePrefResult> {
    // The tabs are filled from the stars once: fill them before a star changes.
    await tabs().ensurePublicationTabs();
    return prefActions().setSourcePrefFromUi({ kind: 'publisher', names: await allNames(pub) }, 'prioritised');
}

/** Not followed: no boost and no active subscription. Throws when the names cannot be had. */
export async function unfollowPublication(pub: FollowablePublication): Promise<UnfollowResult> {
    await tabs().ensurePublicationTabs();
    const subs = subscriptions();
    const res = await prefActions().setSourcePrefFromUi({ kind: 'publisher', names: await allNames(pub) }, 'none');
    const row = await subs.findByPublisherId(pub.publisherId);
    const cancelled =
        row?.status === 'active'
            ? {
                  id: row.id,
                  publisherId: row.publisherId,
                  publisherName: row.publisherName,
                  countryCode: row.countryCode,
                  subscriptionUri: row.subscriptionUri,
                  sourceNames: subs.parseSourceNames(row.sourceNamesJson),
              }
            : null;
    if (cancelled) await subs.cancelSubscription(cancelled.id);
    const undo = async (): Promise<boolean> => {
        const wrote = (res.changeLogIds?.length ?? 0) > 0 || !!res.changeLogId;
        if (wrote && !(await prefActions().revertSourcePrefChange(res))) return false;
        if (cancelled) {
            // Only a subscription still cancelled comes back: a newer answer (declined, re-added) wins.
            const now = await subs.findByPublisherId(cancelled.publisherId);
            if (now?.status !== 'cancelled') return wrote;
            const { id: _id, ...input } = cancelled;
            await subs.upsertSubscription(input);
            return true;
        }
        return wrote;
    };
    return { applied: res.applied || !!cancelled, undo };
}

/**
 * Setup and an add link: the star and the Explore tab, both or neither (throws). `changed` is false when
 * both were there; `undo` takes back only what this call added.
 */
export async function followWithTab(pub: FollowablePublication): Promise<{ changed: boolean; undo: () => Promise<boolean> }> {
    const res = await followPublication(pub);
    const unstar = () => prefActions().revertSourcePrefChange(res);
    let added = false;
    try {
        if (!res.applied) throw new Error('follow not applied');
        added = await tabs().addPublicationTab(pub);
    } catch (error) {
        await unstar();
        throw error;
    }
    const undo = async (): Promise<boolean> => {
        const tabGone = added && (await tabs().removePublicationTab(pub.publisherId));
        const starGone = await unstar();
        return tabGone || starGone;
    };
    return { changed: added || !!res.changeLogIds?.length, undo };
}

export type RemovablePage =
    | { readonly kind: 'country'; readonly id: WorldPageId; readonly alpha2: string }
    | { readonly kind: 'publication'; readonly id: string; readonly pub: FollowablePublication }
    | { readonly kind: 'place'; readonly id: string; readonly place: ExplorePlace };

/** Today's order (it may have changed while the toast was up) with `id` after the neighbour it had in `old`. */
function putBack(id: string, old: readonly string[]): string[] {
    const now = usePageOrderStore.getState().stored ?? [];
    const out = [...new Set([...now, ...old])].filter((other) => other !== id);
    const before = old.slice(0, old.indexOf(id)).reverse().find((other) => out.includes(other));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
    return out;
}

/**
 * An Explore chip's ×: a publication's tab goes (its star and subscription stay), a town's tab goes, a country page goes
 * (a place country is hidden, its place stays). Either leaves the stored order, so a later re-add goes
 * after the last of its kind; Undo puts it back beside its old neighbour. `shownIds`: the chips as they were.
 */
export async function removeExplorePageWithUndo(
    page: RemovablePage,
    shownAs: string,
    t: TFunction,
    ports: { removeCountry: (alpha2: string) => Promise<void>; addCountry: (alpha2: string) => Promise<void> },
    shownIds: readonly string[],
): Promise<void> {
    const stored = usePageOrderStore.getState().stored;
    // A page the stored order does not hold yet has its place only in what was shown.
    const order = stored?.includes(page.id) ? stored : [...new Set([...shownIds, ...(stored ?? [])])];
    try {
        let restore: () => Promise<boolean>;
        if (page.kind === 'publication') {
            if (!(await tabs().removePublicationTab(page.pub.publisherId))) return;
            restore = () => tabs().addPublicationTab(page.pub);
        } else if (page.kind === 'place') {
            await placeTabs().removePlacePage(page.id);
            restore = async () => {
                await placeTabs().addPlacePage(page.place);
                return true;
            };
        } else {
            await ports.removeCountry(page.alpha2);
            // shortcut: Undo of a place country adds a browse row too (addWorldCountry un-hides by adding);
            // harmless while the place exists. Split addWorldCountry if a stray browse page shows up.
            restore = async () => {
                await ports.addCountry(page.alpha2);
                return true;
            };
        }
        if (stored?.includes(page.id)) setWorldPageOrder(stored.filter((id) => id !== page.id));
        toastManager.showUndoToast({
            title: t('explore.pageRemoved', { name: shownAs }),
            undoLabel: t('articleMenu.undo'),
            undoneTitle: t('feedbackTree.undoneTitle'),
            undoTestID: 'explore-remove-undo',
            onUndo: async () => {
                const done = await restore();
                if (done) setWorldPageOrder(putBack(page.id, order));
                return done;
            },
        });
    } catch (error) {
        logger.captureException(error, { tags: { component: 'follow-publication', method: 'removeExplorePageWithUndo' } });
        toastManager.showInfo(t('you.sources.saveError'));
    }
}
