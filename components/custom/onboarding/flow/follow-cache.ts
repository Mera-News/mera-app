// The follow-complete cache (process memory): a typed query's Mera rows are kept so
// continuing a word ("bad" -> "bad bunny") reuses the rows that still match instead of
// asking the model again. A new direction ("badgers"), or too few rows left, asks. Never
// persisted and never instrumented; a fresh launch starts empty.
import type { FollowSuggestion } from '@/lib/onboarding-ai';

const cache = new Map<string, FollowSuggestion[]>();

export const followTextKey = (text: string): string => text.trim().toLowerCase();

/** With fewer rows left than this, Mera has more to say about the longer words. */
const ENOUGH_ROWS = 3;

/** All the rows of the same words, else those whose label still starts with `typed`, from any cached query it continues. */
export function lookupFollowCache(typed: string): FollowSuggestion[] | null {
    const key = followTextKey(typed);
    if (!key) return null;
    const exact = cache.get(key);
    if (exact) return exact;
    const out: FollowSuggestion[] = [];
    for (const [cachedKey, rows] of cache) {
        if (!key.startsWith(cachedKey)) continue;
        for (const row of rows) {
            if (!followTextKey(row.label).startsWith(key)) continue;
            if (!out.some((o) => o.label === row.label)) out.push(row);
        }
    }
    return out.length >= ENOUGH_ROWS ? out : null;
}

export function storeFollowCache(typed: string, rows: readonly FollowSuggestion[]): void {
    const key = followTextKey(typed);
    if (!key || rows.length === 0) return;
    cache.set(key, [...rows]);
}
