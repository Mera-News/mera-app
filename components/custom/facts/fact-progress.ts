// How far a fact with no story yet is, from what the phone already holds. Pure. Null: the normal card.

export type FactProgress = 'offline' | 'finding' | 'failed' | 'fetching' | 'unloaded' | 'empty';

export interface FactProgressInput {
    topicsStatus: string | null | undefined;
    /** When the topics landed. */
    topicsUpdatedAt: string | null | undefined;
    /** Null until the first pass over the database. */
    stats: { topics: number | null; lastNewMs: number | null } | null;
    online: boolean;
    /** A feed sync is running. */
    running: boolean;
    /** Stories are being scored: a sync skipped for that will be run again. */
    scoring: boolean;
    lastRun: number | null;
    doneStart: number | null;
    missed: { start: number; failed: boolean } | null;
}

export function factProgress(i: FactProgressInput): FactProgress | null {
    // A story, now or before: an old fact never goes back to these steps.
    if (i.stats?.lastNewMs != null) return null;
    if (!i.stats?.topics && (i.topicsStatus === 'pending' || i.topicsStatus === 'error')) {
        if (!i.online) return 'offline';
        return i.topicsStatus === 'pending' ? 'finding' : 'failed';
    }
    if (!i.stats) return null;
    const since = Date.parse(i.topicsUpdatedAt ?? '') || 0;
    // Only a sync that STARTED after the topics asked for them. After a relaunch its start is unknown.
    // shortcut: then a run that began before the topics and ended after them counts until the next run.
    if (i.lastRun != null && i.lastRun >= since && (i.doneStart === null || i.doneStart >= since)) return 'empty';
    if (!i.online) return 'offline';
    if (!i.running && i.missed && i.missed.start >= since) {
        if (i.missed.failed) return 'unloaded';
        return i.scoring ? 'fetching' : 'empty';
    }
    return 'fetching';
}
