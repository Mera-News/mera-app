// Headline titles translated by the server: article id to title, for the current app language.
// Kept in memory, and in translation_cache with the article id in place of a source text.
//
// Every module that reaches the database is required inside a function: importing this file must
// not open it.
import { create } from 'zustand';
import { normalizeCode } from '@/lib/supported-languages';

/* eslint-disable @typescript-eslint/no-require-imports */

const MEMORY_CAP = 6000;
const HYDRATE_LIMIT = 4000;
const ARTICLE_ID = /^[0-9a-f]{24}$/;

// The Map is mutated in place and `version` bumped, so a per-id selector re-renders one card.
const useStore = create<{ titles: Map<string, string>; version: number }>(() => ({
    titles: new Map(),
    version: 0,
}));
const titles = (): Map<string, string> => useStore.getState().titles;
/** Ids asked for and not answered yet. */
const expected = new Set<string>();
const notify = (): void => useStore.setState((s) => ({ version: s.version + 1 }));

/** The language the map holds, and a count of the times its content was thrown away. */
let held: string | null = null;
let epoch = 0;
/** How many times the account's titles were reset. */
let resets = 0;
let loading: Promise<void> = Promise.resolve();
let subscribed = false;

function languageStore(): typeof import('@/lib/stores/app-language-store').useAppLanguageStore {
    const { useAppLanguageStore } = require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store');
    if (!subscribed) {
        subscribed = true;
        useAppLanguageStore.subscribe((state, prev) => {
            if (state.appLanguage !== prev.appLanguage && state.appLanguage !== held) void load(state.appLanguage);
        });
    }
    return useAppLanguageStore;
}

export const currentAppLanguage = (): string => languageStore().getState().appLanguage;

/** Changes when the language or the account does: an answer asked for before is then stale. */
export const headlineTitlesEpoch = (): number => epoch;

/** Changes on a reset only: an answer to a request sent before it belongs to the last account. */
export const headlineTitlesResets = (): number => resets;

function adopt(language: string): void {
    if (language === held) return;
    held = language;
    epoch += 1;
    titles().clear();
    expected.clear();
    notify();
}

function put(map: Map<string, string>, id: string, title: string): void {
    map.delete(id);
    map.set(id, title);
    while (map.size > MEMORY_CAP) map.delete(map.keys().next().value as string);
}

function load(language: string): Promise<void> {
    adopt(language);
    loading = readRows(language, epoch);
    return loading;
}

async function readRows(language: string, startedAt: number): Promise<void> {
    if (language === 'en') return;
    try {
        const { Q } = require('@nozbe/watermelondb') as typeof import('@nozbe/watermelondb');
        const database = (require('@/lib/database') as typeof import('@/lib/database')).default;
        const rows = (await database
            .get('translation_cache')
            .query(
                Q.where('target_lang', language),
                Q.where('id', Q.like('%:article:%')),
                Q.sortBy('last_used_at', Q.desc),
                Q.take(HYDRATE_LIMIT),
            )
            .unsafeFetchRaw()) as { source_text: string; translated_text: string }[];
        if (startedAt !== epoch) return;
        // Oldest first, then what landed while the query ran: that is newer than the disk.
        const merged = new Map<string, string>();
        for (const row of rows.reverse()) put(merged, row.source_text, row.translated_text);
        for (const [id, title] of titles()) put(merged, id, title);
        useStore.setState((s) => ({ titles: merged, version: s.version + 1 }));
    } catch (error) {
        (require('@/lib/logger') as typeof import('@/lib/logger')).default.warn('[HeadlineTitles] load failed', {
            language,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

export function useHeadlineTitle(articleId: string | null | undefined): string | undefined {
    return useStore((s) => (articleId ? s.titles.get(articleId) : undefined));
}

export function getHeadlineTitle(articleId: string | null | undefined): string | undefined {
    return articleId ? titles().get(articleId) : undefined;
}

export function setHeadlineTitles(language: string, incoming: Record<string, string>): void {
    if (language !== currentAppLanguage()) return;
    // An answer can be first to name the language: the stored titles still load, under these.
    if (language !== held) void load(language);
    const { rememberTranslation } =
        require('@/lib/database/services/translation-cache-service') as typeof import('@/lib/database/services/translation-cache-service');
    let added = false;
    for (const [id, title] of Object.entries(incoming)) {
        if (!ARTICLE_ID.test(id) || typeof title !== 'string' || !title.trim()) continue;
        put(titles(), id, title);
        rememberTranslation(id, language, title, 'article');
        added = true;
    }
    if (added) notify();
}

export const isHeadlineExpected = (articleId: string): boolean => expected.has(articleId);

export function useHeadlineExpected(articleId: string | null | undefined): boolean {
    return useStore(() => !!articleId && expected.has(articleId));
}

export function expectHeadlineTitles(articleIds: string[], on: boolean): void {
    for (const id of articleIds) {
        if (on) expected.add(id);
        else expected.delete(id);
    }
    notify();
}

export async function hydrateHeadlineTitles(): Promise<void> {
    try {
        // Subscribed before the first await, so the language store's own hydration is seen.
        languageStore();
        const startedAt = epoch;
        const { getSetting } =
            require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');
        const stored = normalizeCode(await getSetting('app_language'));
        if (startedAt !== epoch) return await loading;
        await load(stored ?? currentAppLanguage());
    } catch (error) {
        (require('@/lib/logger') as typeof import('@/lib/logger')).default.warn('[HeadlineTitles] hydrate failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

export function resetHeadlineTitles(): void {
    held = null;
    epoch += 1;
    resets += 1;
    loading = Promise.resolve();
    titles().clear();
    expected.clear();
    notify();
}
