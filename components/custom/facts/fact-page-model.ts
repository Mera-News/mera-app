// The fact page's list and topic numbers, in STORIES (owner Y1). Pure selectors over the fact's row
// of the Feed's own `buildFactRows`.

import type { FactListItem } from '@/components/custom/for-you/fact-list-rows';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

/** A story: its newest article and the rest. */
export interface Story {
    readonly data: ForYouSuggestion;
    readonly members: readonly ForYouSuggestion[];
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

/** The Articles filter: everything, what the Feed shows for this fact, or what Mera discarded. */
export type StoryFilter = 'all' | 'suggested' | 'discarded';

export type StoryItem = Exclude<FactListItem, { kind: 'discarded-header' }>;

/** One list for the filter, newest published first. A leaving story counts as shown until it is gone. */
export function listItems(filter: StoryFilter, items: readonly FactListItem[]): StoryItem[] {
    return items
        .filter(
            (it): it is StoryItem =>
                it.kind !== 'discarded-header' && (filter === 'all' || (filter === 'discarded') === (it.kind === 'discarded')),
        )
        .sort((a, b) => b.group.pubDateMs - a.group.pubDateMs || a.group.data._id.localeCompare(b.group.data._id));
}
