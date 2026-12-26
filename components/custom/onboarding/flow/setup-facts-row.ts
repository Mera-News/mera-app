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
    /** Saved from the home question: Back takes it back and asks again. */
    asked?: boolean;
    skillId?: string;
    /** The home this fact replaced, put back if it is taken back. */
    home: { statement: string; attribute: string | null } | null;
}

export interface SetupFactsRow {
    homeShown: boolean;
    open: OpenFact | null;
    /** Words handed in, or taken back, and not saved yet: put back in the field, never saved by themselves. */
    draft?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function isOpenFact(v: unknown): v is OpenFact {
    if (!isObject(v)) return false;
    const { id, stage, created, words, asked, skillId, home } = v;
    return (
        typeof id === 'string' &&
        (stage === 'topics' || stage === 'news') &&
        typeof created === 'boolean' &&
        typeof words === 'string' &&
        (asked === undefined || typeof asked === 'boolean') &&
        (skillId === undefined || typeof skillId === 'string') &&
        (home === null ||
            (isObject(home) && typeof home.statement === 'string' && (home.attribute === null || typeof home.attribute === 'string')))
    );
}

// Failures are logged without the error: a parse or database error can quote the row, and the row is words.
export async function readSetupFacts(): Promise<SetupFactsRow> {
    try {
        const raw: unknown = JSON.parse((await getSetting(KEY)) ?? 'null');
        if (isObject(raw) && typeof raw.homeShown === 'boolean' && (raw.open === null || isOpenFact(raw.open))) {
            const { draft } = raw;
            return { homeShown: raw.homeShown, open: raw.open, ...(typeof draft === 'string' && draft ? { draft } : {}) };
        }
    } catch {
        logger.warn('[onboarding] facts row not read');
    }
    return { homeShown: false, open: null };
}

export async function writeSetupFacts(row: SetupFactsRow): Promise<void> {
    try {
        await setSetting(KEY, JSON.stringify(row));
    } catch {
        logger.warn('[onboarding] facts row not written');
    }
}

export async function clearSetupFacts(): Promise<void> {
    try {
        await deleteSetting(KEY);
    } catch {
        logger.warn('[onboarding] facts row not cleared');
    }
}
