// The follow-complete cache (process memory): a typed query's Mera rows are kept, per country and language,
// so continuing a word ("bad" -> "bad bunny") reuses the rows that still match instead of
// asking the model again. A new direction ("badgers"), or too few rows, asks. Never
// persisted and never instrumented; a fresh launch starts empty.
import type { FollowSuggestion } from '@/lib/onboarding-ai';

/** The rows of each typed query, by the country and language they were asked for. */
const caches = new Map<string, Map<string, FollowSuggestion[]>>();

export const followTextKey = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, ' ');

const plain = (text: string): string => followTextKey(text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** Scripts written without spaces: a word there starts anywhere. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Whether every typed word starts a word of the row's name or search: "epstein f" fits "Jeffrey Epstein files". */
function fits(row: FollowSuggestion, typed: string): boolean {
    const words = ` ${plain(`${row.label} ${row.search}`)}`;
    return plain(typed).split(' ').every((w) => words.includes(UNSPACED.test(w) ? w : ` ${w}`));
}

/** With fewer rows than this, Mera may have more to say: her next answer to the same words is often another one. */
const ENOUGH_ROWS = 3;

/**
 * All the rows of the same words, else those `typed` still fits, from any cached query it continues; none already `followed` (keys of labels and searches). `enough`: Mera need not be asked again.
 */
export function lookupFollowCache(scope: string, typed: string, followed: ReadonlySet<string>): { rows: FollowSuggestion[]; enough: boolean } {
    const key = followTextKey(typed);
    const cache = caches.get(scope) ?? new Map<string, FollowSuggestion[]>();
    const open = (rows: readonly FollowSuggestion[]) => rows.filter((r) => !followed.has(followTextKey(r.label)) && !followed.has(followTextKey(r.search)));
    const exact = open(cache.get(key) ?? []);
    if (exact.length > 0) return { rows: exact, enough: exact.length >= ENOUGH_ROWS };
    const out: FollowSuggestion[] = [];
    for (const [cachedKey, rows] of cache) {
        if (!key.startsWith(cachedKey)) continue;
        for (const row of open(rows)) {
            if (!fits(row, key)) continue;
            if (!out.some((o) => o.label === row.label)) out.push(row);
        }
    }
    return { rows: out, enough: out.length >= ENOUGH_ROWS };
}

/** The rows not already among `kept`, by label or by search. */
export const newRows = (kept: readonly FollowSuggestion[], rows: readonly FollowSuggestion[]): FollowSuggestion[] =>
    rows.filter((r) => !kept.some((k) => followTextKey(k.label) === followTextKey(r.label) || followTextKey(k.search) === followTextKey(r.search)));

/** Keeps an answer with the earlier rows that still fit, as they show together: coming back to these words finds them all. */
export function storeFollowCache(scope: string, typed: string, rows: readonly FollowSuggestion[]): void {
    const key = followTextKey(typed);
    if (!key || rows.length === 0) return;
    if (!caches.has(scope)) caches.set(scope, new Map());
    const kept = lookupFollowCache(scope, typed, new Set()).rows;
    caches.get(scope)!.set(key, [...kept, ...newRows(kept, rows)]);
}
