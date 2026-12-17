// The fact page's numbers, in STORIES (owner Y1): Impactful is this fact's
// section from the Feed's own `buildFactRows` (so its count matches the
// sectioned header), Not impactful is what this fact's topics found in the
// last 48 hours and Mera left out, grouped into stories the same way. Both are
// in-memory selectors over the For You store: no new storage.

import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import {
    buildStoryGroups,
    DISPLAY_GROUPING_OPTIONS,
    groupableOf,
    pickRepresentative,
} from '@/lib/algorithms/story-grouping';
import { isMutedPublication, type RankingContext } from '@/lib/feed-ordering/publication-tags';
import { isReadBelowGate } from '@/lib/feed-ordering/pending-visibility';
import { FEED_WINDOW_MS, isWithinWindow } from '@/lib/stores/fact-rows-selector';
import type { FactRowGroup } from '@/lib/stores/fact-rows-selector';
import type { ReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

/** A story: its newest article and the rest. */
export interface Story {
    readonly data: ForYouSuggestion;
    readonly members: readonly ForYouSuggestion[];
}

function pubMs(s: ForYouSuggestion): number {
    const t = Date.parse(s.firstPubDate ?? '');
    return Number.isFinite(t) ? t : 0;
}

/** Found through this fact, then left out: below the bar, hidden by a filter
 *  (`excluded`) or already read. Rows still being scored are neither side. */
export function isLeftOut(s: ForYouSuggestion): boolean {
    if (s.status === ArticleSuggestionStatus.Excluded || s.status === ArticleSuggestionStatus.AlreadyRead) return true;
    // Same rule as the Feed's Discarded pool (`isDiscardedVisible`), so the two totals agree.
    return isReadBelowGate(s) || s.status === ArticleSuggestionStatus.ReasonSkipped;
}

/**
 * This fact's left-out stories inside the 48-hour window, newest first. A Not
 * preferred publication stays out, like the Feed's own Discarded view: it was
 * the reader's choice, so it is not Mera's to offer back.
 *
 * ponytail: grouped among themselves only, so one story with some articles
 * picked and some left out counts on both sides. Group across both pools if
 * the two totals ever need to be exact.
 */
export function leftOutStories(
    suggestions: readonly ForYouSuggestion[],
    factId: string,
    nowMs: number,
    ctx: RankingContext | null = null,
    readSnapshot?: ReadSnapshot,
): Story[] {
    const cutoff = nowMs - FEED_WINDOW_MS;
    const pool = suggestions.filter(
        (s) =>
            (s.factIds ?? []).includes(factId) &&
            isWithinWindow(s, cutoff, readSnapshot) &&
            isLeftOut(s) &&
            !isMutedPublication(s.publication_name, ctx),
    );
    if (pool.length === 0) return [];
    const groups = buildStoryGroups(pool.map(groupableOf), DISPLAY_GROUPING_OPTIONS);
    return groups
        .map((g) => {
            const rep = pickRepresentative(g, (a, b) => pubMs(b.s) - pubMs(a.s)).s;
            return { data: rep, members: g.map((it) => it.s).filter((m) => m._id !== rep._id) };
        })
        .sort((a, b) => pubMs(b.data) - pubMs(a.data));
}

/**
 * Stories per topic of this fact, across both lists: a story counts once for
 * every topic any of its articles matched. Keyed by topic id, and by the
 * lower-cased text for matches that carry no id.
 */
export function storiesPerTopic(stories: readonly Story[]): (topic: { id: string; text: string }) => number {
    const byKey = new Map<string, number>();
    for (const story of stories) {
        const keys = new Set<string>();
        for (const s of [story.data, ...story.members]) {
            for (const m of s.matchedTopics ?? []) {
                if (m.topicId) keys.add(`id:${m.topicId}`);
                keys.add(`text:${m.text.trim().toLowerCase()}`);
            }
        }
        for (const k of keys) byKey.set(k, (byKey.get(k) ?? 0) + 1);
    }
    return (topic) => byKey.get(`id:${topic.id}`) ?? byKey.get(`text:${topic.text.trim().toLowerCase()}`) ?? 0;
}

/** The Recent articles filter: everything, what the Feed shows for this fact,
 *  or what this fact found and left out of the Feed. */
export type StoryFilter = 'all' | 'suggested' | 'discarded';

export interface FilteredStory {
    readonly story: FactRowGroup | Story;
    /** Left out of the Feed: the row offers "This was relevant". */
    readonly left: boolean;
}

/** One list for the filter, newest first. `picked` is this fact's Feed section
 *  (`buildFactRows`), `leftOut` is `leftOutStories`. */
export function filterStories(
    filter: StoryFilter,
    picked: readonly FactRowGroup[],
    leftOut: readonly Story[],
): FilteredStory[] {
    const a = filter === 'discarded' ? [] : picked.map((story) => ({ story, left: false, ms: story.pubDateMs }));
    const b = filter === 'suggested' ? [] : leftOut.map((story) => ({ story, left: true, ms: pubMs(story.data) }));
    return [...a, ...b].sort((x, y) => y.ms - x.ms).map(({ story, left }) => ({ story, left }));
}
