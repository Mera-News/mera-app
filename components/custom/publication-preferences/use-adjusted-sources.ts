// Every publication the reader has tagged (More, Muted, Subscribed),
// one entry per publication, plus the country scopes: the Sources screen's
// list and the Profile hub's Sources row read the same entries, so the two
// can never disagree about what is tagged.

import { useEffect, useMemo, useState } from 'react';

import type PublicationPreferenceModel from '@/lib/database/models/PublicationPreference';
import type UserPublicationSubscriptionModel from '@/lib/database/models/UserPublicationSubscription';
import { publisherPrefNames, resolvePrefLevel } from '@/lib/algorithms/publication-pref-level';
import {
    observeActive,
    weightToPrefKind,
    type PublicationPrefKind,
} from '@/lib/database/services/publication-preference-service';
import { groupPrefRowsByPublication, type PrefRowGroup } from '@/lib/database/services/publisher-source-names';
import {
    normalizeSubscriptionName,
    observeActive as observeActiveSubscriptions,
    parseSourceNames,
} from '@/lib/database/services/user-publication-subscription-service';
import { useWipeEpoch } from '@/lib/stores/wipe-epoch';

/** A country scope ("More from Germany"): no publication page, so it keeps
 *  its in-place row. */
export interface AdjustedSource {
    readonly group: PrefRowGroup<PublicationPreferenceModel>;
    /** The row that stands for the group: its strongest setting. */
    readonly pref: PublicationPreferenceModel;
    readonly kind: PublicationPrefKind | null;
}

/** One tagged publication. Opens its publication page. */
export interface TaggedPublication {
    readonly key: string;
    readonly displayName: string;
    readonly publisherId: string | null;
    /** Alpha-3, from a subscription; preference rows carry no country. */
    readonly countryCode: string | null;
    /** More or Mute; null when only Subscribed. */
    readonly kind: PublicationPrefKind | null;
    readonly subscribed: boolean;
    /** Every name its preference is written under, so the row's star writes without a lookup. */
    readonly names: readonly string[];
}

type SubscriptionLike = Pick<UserPublicationSubscriptionModel, 'publisherId' | 'publisherName' | 'countryCode' | 'sourceNamesJson'>;

/**
 * The row that stands for a group: its strongest setting, so the tag shows
 * what the publication's preference IS. A mute wins over "more", the same
 * rule the publication page reads by.
 */
export function representativeOf(group: PrefRowGroup<PublicationPreferenceModel>): PublicationPreferenceModel {
    const rows = group.rows;
    if (group.names.length === 0 || rows.length === 1) return rows[0];
    const level = resolvePrefLevel(rows, group.names);
    return level === 'muted'
        ? rows.reduce((a, b) => (b.weight < a.weight ? b : a))
        : rows.reduce((a, b) => (b.weight > a.weight ? b : a));
}

/**
 * Merge preference rows and subscriptions into one entry per publication.
 * A subscription joins a preference group by publisher id, or by any of its
 * SOURCE names (a source is often named unlike its publisher); otherwise it
 * is its own entry. Publications sort by name; scopes keep their order.
 */
export function buildTaggedSources(
    prefs: readonly PublicationPreferenceModel[],
    subscriptions: readonly SubscriptionLike[],
): { publications: TaggedPublication[]; scopes: AdjustedSource[] } {
    const scopes: AdjustedSource[] = [];
    const publications: TaggedPublication[] = [];
    const unmatched = new Set(subscriptions);
    for (const group of groupPrefRowsByPublication(prefs)) {
        const pref = representativeOf(group);
        const kind = weightToPrefKind(pref.weight);
        // A stored Fewer (the retired level) keeps its ranking effect but is not listed.
        if (pref.scopeKind != null) {
            if (kind === 'boost') scopes.push({ group, pref, kind });
            continue;
        }
        const names = new Set(group.names.map(normalizeSubscriptionName));
        const sub = subscriptions.find(
            (s) =>
                (group.publisherId != null && s.publisherId === group.publisherId) ||
                parseSourceNames(s.sourceNamesJson).some((n) => names.has(normalizeSubscriptionName(n))),
        );
        if (sub) unmatched.delete(sub);
        if (!sub && kind === 'deprioritize') continue;
        publications.push({
            key: group.key,
            displayName: sub?.publisherName ?? pref.publicationName,
            publisherId: sub?.publisherId ?? group.publisherId,
            countryCode: sub?.countryCode ?? null,
            kind: kind === 'deprioritize' ? null : kind,
            subscribed: !!sub,
            // A write under part of a publication's names reaches part of its news: add the subscription's set.
            names: sub ? publisherPrefNames(group.names, parseSourceNames(sub.sourceNamesJson)) : group.names,
        });
    }
    for (const sub of unmatched) {
        publications.push({
            key: `subscription:${sub.publisherId}`,
            displayName: sub.publisherName,
            publisherId: sub.publisherId,
            countryCode: sub.countryCode,
            kind: null,
            subscribed: true,
            names: parseSourceNames(sub.sourceNamesJson),
        });
    }
    publications.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return { publications, scopes };
}

/** The Publications page's filter chips. Subscribed counts as Preferred (it implies it). */
export type SourceFilter = 'all' | 'preferred' | 'notPreferred' | 'subscribed';

export function filterTagged(pubs: readonly TaggedPublication[], filter: SourceFilter): TaggedPublication[] {
    if (filter === 'all') return [...pubs];
    if (filter === 'preferred') return pubs.filter((p) => p.kind === 'boost' || p.subscribed);
    if (filter === 'notPreferred') return pubs.filter((p) => p.kind === 'mute');
    return pubs.filter((p) => p.subscribed);
}

export function useAdjustedSources(): {
    readonly publications: readonly TaggedPublication[];
    readonly scopes: readonly AdjustedSource[];
    readonly isLoading: boolean;
} {
    const [items, setItems] = useState<PublicationPreferenceModel[]>([]);
    const [subscriptions, setSubscriptions] = useState<UserPublicationSubscriptionModel[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const wipes = useWipeEpoch();

    // OBSERVED, both tables: removing a subscription touches only
    // `user_publication_subscriptions`, so a refetch keyed on the preference
    // list would leave the tag showing until a remount.
    useEffect(() => {
        const sub = observeActiveSubscriptions().subscribe(setSubscriptions);
        return () => sub.unsubscribe();
    }, [wipes]);

    useEffect(() => {
        const sub = observeActive().subscribe((rows) => {
            setItems(rows);
            setIsLoading(false);
        });
        return () => sub.unsubscribe();
    }, [wipes]);

    const { publications, scopes } = useMemo(() => buildTaggedSources(items, subscriptions), [items, subscriptions]);
    return { publications, scopes, isLoading };
}
