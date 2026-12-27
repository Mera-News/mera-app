// What setup's facts page was doing, in one settings row, so a relaunch reopens the open fact. It holds the
// reader's words: it never goes into a log, and stays off the backup's list of setting names.
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';

const KEY = 'onboarding_facts';

export interface OpenFact {
    id: string;
    stage: 'topics' | 'news';
    created: boolean;
    words: string;
    skillId?: string;
    /** The home this fact replaced, put back if it is taken back. */
    home: { statement: string; attribute: string | null } | null;
}

export interface SetupFactsRow {
    open: OpenFact | null;
    /** Words handed in, or taken back, and not saved yet: put back in the field, never saved by themselves. */
    draft?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function isOpenFact(v: unknown): v is OpenFact {
    if (!isObject(v)) return false;
    const { id, stage, created, words, skillId, home } = v;
    return (
        typeof id === 'string' &&
        (stage === 'topics' || stage === 'news') &&
        typeof created === 'boolean' &&
        typeof words === 'string' &&
        (skillId === undefined || typeof skillId === 'string') &&
        (home === null ||
            (isObject(home) && typeof home.statement === 'string' && (home.attribute === null || typeof home.attribute === 'string')))
    );
}

// Failures are logged without the error: a parse or database error can quote the row, and the row is words.
export async function readSetupFacts(): Promise<SetupFactsRow> {
    try {
        const raw: unknown = JSON.parse((await getSetting(KEY)) ?? 'null');
        // A released app's row also holds fields this one no longer reads.
        if (isObject(raw) && (raw.open === null || isOpenFact(raw.open))) {
            const { draft } = raw;
            return { open: raw.open, ...(typeof draft === 'string' && draft ? { draft } : {}) };
        }
    } catch {
        logger.warn('[onboarding] facts row not read');
    }
    return { open: null };
}

/** True once the page has been open in this setup. */
export async function setupFactsOpened(): Promise<boolean> {
    try {
        return (await getSetting(KEY)) !== null;
    } catch {
        return false;
    }
}

export async function writeSetupFacts(row: SetupFactsRow): Promise<void> {
    try {
        await setSetting(KEY, JSON.stringify(row));
    } catch {
        logger.warn('[onboarding] facts row not written');
    }
}

// The trial was started on setup's own page: that page is not shown to this reader again.
const TRIAL_KEY = 'onboarding_trial_started';

export async function readTrialStartedHere(): Promise<boolean> {
    try {
        return (await getSetting(TRIAL_KEY)) !== null;
    } catch {
        return false;
    }
}

export async function writeTrialStartedHere(): Promise<void> {
    try {
        await setSetting(TRIAL_KEY, 'true');
    } catch {
        logger.warn('[onboarding] trial start not noted');
    }
}

export async function clearSetupFacts(): Promise<void> {
    try {
        await deleteSetting(TRIAL_KEY);
        await deleteSetting(KEY);
    } catch {
        logger.warn('[onboarding] facts row not cleared');
    }
}
