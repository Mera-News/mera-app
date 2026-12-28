// The fact page's list and topic numbers, in STORIES (owner Y1). Pure selectors over the fact's row
// of the Feed's own `buildFactRows`.

import { compareStories, type StorySort } from '@/components/custom/feed/story-order';
import type { FactListItem } from '@/components/custom/for-you/fact-list-rows';
import { isMutedPublication, type RankingContext } from '@/lib/feed-ordering/publication-tags';
import type { FactRowGroup } from '@/lib/stores/fact-rows-selector';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

/** A story: its newest article and the rest. */
export interface Story {
    readonly data: ForYouSuggestion;
    readonly members: readonly ForYouSuggestion[];
}

/**
 * A row's stories as the page lists them: without publications muted since the row was built, newest
 * first. A story whose front is muted goes whole.
 */
export function shownStories(groups: readonly FactRowGroup[], ctx: RankingContext | null): FactRowGroup[] {
    return groups
        .filter((g) => !isMutedPublication(g.data.publication_name, ctx))
        .sort((a, b) => b.pubDateMs - a.pubDateMs || a.data._id.localeCompare(b.data._id));
}

/**
 * The stories of each topic, for the topic's row (their number) and the list it opens: a story is listed
 * once for every topic any of its articles matched. Keyed by topic id, and by the
 * lower-cased text for matches that carry no id.
 */
export function storiesPerTopic<T extends Story>(stories: readonly T[]): (topic: { id?: string; text: string }) => readonly T[] {
    const byKey = new Map<string, T[]>();
    for (const story of stories) {
        const keys = new Set<string>();
        for (const s of [story.data, ...story.members]) {
            for (const m of s.matchedTopics ?? []) {
                if (m.topicId) keys.add(`id:${m.topicId}`);
                keys.add(`text:${m.text.trim().toLowerCase()}`);
            }
        }
        for (const k of keys) {
            const listed = byKey.get(k);
            if (listed) listed.push(story);
            else byKey.set(k, [story]);
        }
    }
    return (topic) => byKey.get(`id:${topic.id}`) ?? byKey.get(`text:${topic.text.trim().toLowerCase()}`) ?? [];
}

/**
 * The page's list: the stories Mera suggests or has not read, in the chosen order, or the discarded ones
 * alone, newest first. A leaving story keeps its place until it is gone.
 */
export function listItems(discardedOnly: boolean, sort: StorySort, items: readonly FactListItem[]): FactListItem[] {
    const compare = compareStories(discardedOnly ? 'newest' : sort);
    const of = (it: FactListItem) => ({
        id: it.group.data._id,
        relevance: it.group.data.relevance,
        pubDateMs: it.group.pubDateMs,
        unread: it.kind === 'group' && it.unread,
    });
    return items.filter((it) => (it.kind === 'discarded') === discardedOnly).sort((a, b) => compare(of(a), of(b)));
}
