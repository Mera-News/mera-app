// How far a fact with no story yet is, from what the phone already holds. Pure. Null: the normal card.

export type FactProgress = 'offline' | 'finding' | 'failed' | 'fetching' | 'unloaded' | 'empty';

/** When every finished topic run started marking its fact (`topics_settled`, mera-news-client). */
const SETTLED_MARKER_SINCE_MS = Date.UTC(2026, 10, 4);

export interface FactProgressInput {
    topicsStatus: string | null | undefined;
    /** When the topics landed. */
    topicsUpdatedAt: string | null | undefined;
    createdAt: string;
    /** The fact's own record lists topics: known before any pass over the database. */
    hasTopics: boolean;
    /** Some topic run has finished for this fact. */
    settled: boolean;
    /** The run finished and found none. */
    emptyTopics: boolean;
    /** Null until the first pass over the database. */
    stats: { lastNewMs: number | null } | null;
    /** Every story the fact's page lists, discarded ones too. */
    articles: number;
    online: boolean;
    /** A feed sync is running. */
    running: boolean;
    lastRun: number | null;
    doneStart: number | null;
    /** Start of a later run that ended without fetching. */
    missedStart: number | null;
}

export function factProgress(i: FactProgressInput): FactProgress | null {
    // A story, now or before: an old fact never goes back to these steps.
    if (i.stats?.lastNewMs != null || i.articles > 0) return null;
    const done = i.topicsStatus === 'done';
    // Topics are saved before the run is marked: a first run still under way can already list some.
    const firstRun = i.topicsStatus === 'pending' && !i.settled && Date.parse(i.createdAt) >= SETTLED_MARKER_SINCE_MS;
    if (firstRun || (!i.hasTopics && (i.topicsStatus === 'pending' || i.topicsStatus === 'error' || (done && i.emptyTopics)))) {
        if (!i.online) return 'offline';
        return i.topicsStatus === 'pending' ? 'finding' : 'failed';
    }
    if (!i.stats) return null;
    // A run over topics it already has restamps them: judge by the fact's age, so it keeps its sentence.
    const since = Date.parse((done ? i.topicsUpdatedAt : i.createdAt) ?? '') || 0;
    // Only a sync that STARTED after the topics asked for them. After a relaunch its start is unknown.
    // shortcut: then a run that began before the topics and ended after them counts until the next run.
    if (i.lastRun != null && i.lastRun >= since && (i.doneStart === null || i.doneStart >= since)) return 'empty';
    if (!i.online) return 'offline';
    if (!i.running && i.missedStart !== null && i.missedStart >= since) return 'unloaded';
    return 'fetching';
}
