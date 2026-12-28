// Explore's publication tabs: a list of their own in the settings row `explore_publications`, filled once
// from the stars and subscriptions. No row = not moved yet, '[]' = the reader has none. A publication's
// star and its tab are two things from then on. Errors here carry no publication name.
import { Q } from '@nozbe/watermelondb';
import { useEffect, useMemo, useState } from 'react';

import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import {
    buildTaggedSources,
    useAdjustedSources,
    type TaggedPublication,
} from '@/components/custom/publication-preferences/use-adjusted-sources';
import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import database from '@/lib/database';
import type Setting from '@/lib/database/models/Setting';
import { getActive as getActivePrefs } from '@/lib/database/services/publication-preference-service';
import {
    groupPrefRowsByPublication,
    knownSourceNamesForPublisher,
    PUBLISHER_SOURCE_NAMES_SETTING,
} from '@/lib/database/services/publisher-source-names';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { getActive as getActiveSubscriptions } from '@/lib/database/services/user-publication-subscription-service';
import logger from '@/lib/logger';
import { useWipeEpoch } from '@/lib/stores/wipe-epoch';

const KEY = 'explore_publications';

interface Entry {
    /** Null for a star whose publisher this phone does not know yet. */
    readonly publisherId: string | null;
    readonly rawName: string;
    /** Alpha-3. */
    readonly countryCode: string | null;
}

/** Starred or Subscribed: what made a tab before the list was stored. */
const starred = (tagged: readonly TaggedPublication[]) => tagged.filter((p) => p.kind === 'boost' || p.subscribed);

let badRowReported = false;

/** Null when there is no list: no row, or one that cannot be read. */
function parse(raw: string | null): Entry[] | null {
    if (raw === null) return null;
    try {
        const list: unknown = JSON.parse(raw);
        if (Array.isArray(list)) {
            return list.filter(
                (e): e is Entry =>
                    typeof e?.rawName === 'string' && (e.publisherId === null || typeof e.publisherId === 'string'),
            );
        }
    } catch {
        // Reported below: a parse error quotes its input.
    }
    if (!badRowReported) {
        badRowReported = true;
        logger.captureException(new Error('explore tabs row is unreadable'), { tags: { module: 'publication-tabs' } });
    }
    return null;
}

const idOf = (e: Entry): string | null =>
    e.publisherId ?? groupPrefRowsByPublication([{ publicationName: e.rawName, weight: 1 }])[0].publisherId;

/** One tab per publisher id; an entry with no known id has no tab yet. */
function toTabs(entries: readonly Entry[]): FollowablePublication[] {
    const tabs = new Map<string, FollowablePublication>();
    for (const e of entries) {
        const publisherId = idOf(e);
        if (!publisherId || tabs.has(publisherId)) continue;
        const sourceNames = knownSourceNamesForPublisher(publisherId) ?? undefined;
        tabs.set(publisherId, { publisherId, rawName: e.rawName, countryCode: e.countryCode, sourceNames });
    }
    return [...tabs.values()];
}

// One job at a time, each reading the row afresh: no copy of the list outlives a job.
let tail: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
}

const save = (entries: readonly Entry[]) => setSetting(KEY, JSON.stringify(entries));

/** The stored list; the first time, today's stars and subscriptions written as that list. */
async function readOrMove(): Promise<Entry[]> {
    const stored = parse(await getSetting(KEY));
    if (stored) return stored;
    const [prefs, subs] = await Promise.all([getActivePrefs(), getActiveSubscriptions()]);
    const seed = starred(buildTaggedSources(prefs, subs).publications).map((p) => ({
        publisherId: p.publisherId,
        rawName: p.displayName,
        countryCode: p.countryCode,
    }));
    await save(seed);
    return seed;
}

async function change(job: () => Promise<boolean>): Promise<boolean> {
    try {
        return await queued(job);
    } catch (error) {
        throw new Error(`publication tabs not saved (${(error as Error)?.name})`);
    }
}

/** A tab kept by name takes its id once known: the publisher's source names may change later. */
async function keepKnownIds(): Promise<void> {
    const entries = await readOrMove();
    const known = entries.map((e) => (e.publisherId ? e : { ...e, publisherId: idOf(e) }));
    if (known.some((e, i) => e.publisherId !== entries[i].publisherId)) await save(known);
}

export async function ensurePublicationTabs(): Promise<void> {
    try {
        await queued(keepKnownIds);
    } catch (error) {
        // No row is left behind, so the next launch tries again.
        logger.captureException(new Error(`explore tabs not moved (${(error as Error)?.name})`), {
            tags: { module: 'publication-tabs' },
        });
    }
}

/** After a wipe: an empty list, behind any move still running, so the old account's cannot land in the
 *  new database. Local only: a wipe never writes to a pod. */
export const resetPublicationTabs = (): Promise<void> =>
    queued(() => setSetting.local(KEY, '[]')).catch(() => undefined);

/** True when the tab is new. */
export function addPublicationTab(pub: FollowablePublication): Promise<boolean> {
    return change(async () => {
        const entries = await readOrMove();
        if (entries.some((e) => idOf(e) === pub.publisherId)) return false;
        const entry = { publisherId: pub.publisherId, rawName: pub.rawName, countryCode: pub.countryCode ?? null };
        // A name kept without an id is this publication: it takes the id and keeps its place.
        const at = entries.findIndex((e) => !idOf(e) && normalizePrefName(e.rawName) === normalizePrefName(pub.rawName));
        await save(at < 0 ? [...entries, entry] : entries.map((e, i) => (i === at ? entry : e)));
        return true;
    });
}

/** True when the tab was there. */
// shortcut: a kept name not yet tied to this publisher survives, so its tab can come back once it is;
// store ids as they are learned if readers see it.
export function removePublicationTab(publisherId: string): Promise<boolean> {
    return change(async () => {
        const entries = await readOrMove();
        const rest = entries.filter((e) => idOf(e) !== publisherId);
        if (rest.length === entries.length) return false;
        await save(rest);
        return true;
    });
}

/** Live; null until first read. While there is no list: the tabs worked out from the stars, as before. */
export function usePublicationTabs(): readonly FollowablePublication[] | null {
    const { publications } = useAdjustedSources();
    const [row, setRow] = useState<{ value: string | null }>();

    const wipes = useWipeEpoch();
    useEffect(() => {
        // The names row is watched too: a kept name gets its tab when its publisher becomes known.
        const sub = database
            .get<Setting>('settings')
            .query(Q.where('key', Q.oneOf([KEY, PUBLISHER_SOURCE_NAMES_SETTING])))
            .observeWithColumns(['value'])
            .subscribe((rows) => setRow({ value: rows.find((r) => r.key === KEY)?.value ?? null }));
        return () => sub.unsubscribe();
    }, [wipes]);

    return useMemo(() => {
        if (!row) return null;
        const entries = parse(row.value);
        if (entries) return toTabs(entries);
        return starred(publications)
            .filter((p) => !!p.publisherId)
            .map((p) => ({ publisherId: p.publisherId!, rawName: p.displayName, countryCode: p.countryCode, sourceNames: p.names }));
    }, [row, publications]);
}
