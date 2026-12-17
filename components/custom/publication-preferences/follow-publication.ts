// Following a publication (owner): followed IS Preferred, and Subscribed always counts as followed
// (Subscribed implies Preferred). The one writer pair for the source rows' star, the Explore setup
// sheet, an Explore chip's × and the publication page's preference control, so a publication's chip
// appears and goes in Explore the same way from every one of them.
//  - follow: a boost under EVERY name the publication is known by (fetched first: a write under part
//    of its names reaches part of its news, so a failed fetch refuses the write by throwing).
//  - unfollow: clears those boosts AND cancels an active subscription; its `undo` restores both. The
//    undo is compare-and-set: a newer change to the preference refuses the whole undo.
// Database services are required at call time: Explore's shell suites must not load SQLite.
import type { TFunction } from 'i18next';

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

function allNames(pub: FollowablePublication): Promise<string[]> {
    return sourceNames().fetchPublicationPrefNames({ publisherId: pub.publisherId, publisherName: pub.rawName, sourceNames: pub.sourceNames });
}

/** Preferred under every name. Throws when the names cannot be had. */
export async function followPublication(pub: FollowablePublication): Promise<SetSourcePrefResult> {
    return prefActions().setSourcePrefFromUi({ kind: 'publisher', names: await allNames(pub) }, 'prioritised');
}

/** Subscribed keeps no Preferred boost. Clears it to no level: a revert would bring back a mute it replaced. */
export async function dropPublicationBoost(pub: FollowablePublication): Promise<SetSourcePrefResult> {
    return prefActions().setSourcePrefFromUi({ kind: 'publisher', names: await allNames(pub) }, 'none');
}

/** Not followed: no boost and no active subscription. Throws when the names cannot be had. */
export async function unfollowPublication(pub: FollowablePublication): Promise<UnfollowResult> {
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

export type RemovablePage =
    | { readonly kind: 'country'; readonly id: WorldPageId; readonly alpha2: string }
    | { readonly kind: 'publication'; readonly id: string; readonly pub: FollowablePublication };

/**
 * An Explore chip's ×: a publication is unfollowed (Subscribed goes too), a country page goes (a
 * place country is hidden, its place stays). Either leaves the stored order, so a later re-add lands
 * at the end; Undo puts back the page, its slot and, for a publication, its subscription.
 */
export async function removeExplorePageWithUndo(
    page: RemovablePage,
    shownAs: string,
    t: TFunction,
    ports: { removeCountry: (alpha2: string) => Promise<void>; addCountry: (alpha2: string) => Promise<void> },
): Promise<void> {
    const stored = usePageOrderStore.getState().stored;
    try {
        let restore: () => Promise<boolean>;
        if (page.kind === 'publication') {
            const res = await unfollowPublication(page.pub);
            if (!res.applied) return;
            restore = res.undo;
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
                if (done && stored) setWorldPageOrder(stored);
                return done;
            },
        });
    } catch (error) {
        logger.captureException(error, { tags: { component: 'follow-publication', method: 'removeExplorePageWithUndo' } });
        toastManager.showInfo(t('you.sources.saveError'));
    }
}
