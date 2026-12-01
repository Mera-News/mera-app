// Every onboarding answer is written through the app's existing writers, the moment it is given:
//   country -> a `locations` home row with no city (no fact)
//   follow  -> a tracked topic plus a `tracked_stories` row (`trackStoryWithProposal`)
//   fact    -> `commitFactChoices`, which also starts topic generation
// Sources and notification hours are written by their own screens (publication preferences,
// `pending-notification-hours.ts`); this module only reads the sources back.
import { firstValueFrom } from 'rxjs';

import { commitFactChoices, type FactChoiceCommit } from '@/lib/chat-tools/fact-commit';
import type { FeedbackSubject } from '@/lib/tracking/feedback-subject';
import { addUserLocation, deleteUserLocation } from '@/lib/database/services/location-persona-actions';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { normalizeTopicText } from '@/lib/database/services/topic-service';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import { makeFollowStorySubject } from '@/lib/news-harness/follow-story';
import { deleteTrackedStoryById, trackStoryWithProposal } from '@/lib/tracking/track-actions';

import { kickOnboardingFeedSync } from './background';
import { isCountryRow } from './progress';

/** The reader's country, alpha-2. A change removes the earlier row first: `addUserLocation` only merges. */
export async function saveOnboardingCountry(alpha2: string): Promise<void> {
    const code = alpha2.trim().toUpperCase();
    const rows = (await getAllLocations()).filter(isCountryRow);
    if (!(rows.length === 1 && rows[0].countryCode.toUpperCase() === code)) {
        for (const row of rows) await deleteUserLocation(row);
        await addUserLocation({ city: null, region: null, countryCode: code, role: 'home' });
    }
    // A place alone drives a sync: the country's headlines start downloading and being read now.
    kickOnboardingFeedSync();
}

/** The active followed story for this search text, if any. Free-text follows have no article to dedupe on. */
async function findFollowed(searchText: string) {
    const key = normalizeTopicText(searchText);
    const stories = await firstValueFrom(observeActiveStories());
    return stories.find((s) => s.topicText != null && normalizeTopicText(s.topicText) === key) ?? null;
}

/** Follow a story from text. A second tap on the same text answers 'already'. */
export async function followOnboardingStory(scope: {
    label: string;
    searchText: string;
}): Promise<'followed' | 'already' | 'skipped'> {
    if (await findFollowed(scope.searchText)) return 'already';
    // trackStoryWithProposal starts the follow's feed sync itself.
    return trackStoryWithProposal(makeFollowStorySubject() as FeedbackSubject, scope);
}

/** The id of the active followed story for this search text, if any (a page records which it holds). */
export async function followedStoryId(searchText: string): Promise<string | null> {
    return (await findFollowed(searchText))?.id ?? null;
}

/** Undo a follow when its chip is removed: the story row goes and its topic is retired. */
export async function unfollowOnboardingStory(searchText: string): Promise<boolean> {
    const story = await findFollowed(searchText);
    return story ? deleteTrackedStoryById(story.id) : true;
}

/**
 * Save one fact on the pick tap. `commitFactChoices` starts the fact's topic generation and the feed
 * sync, so the news page opens with news on its way. The place is no longer asked here.
 */
export async function saveOnboardingFact(statement: string, opts: { skillId?: string } = {}): Promise<{ factId: string }> {
    const choice: FactChoiceCommit = { statement };
    if (opts.skillId) choice.skillId = opts.skillId;
    const { savedFacts } = await commitFactChoices([choice]);
    const saved = savedFacts[0];
    if (!saved) throw new Error('fact not saved');
    return { factId: saved.id };
}
