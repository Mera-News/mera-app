// The one seam between the onboarding screens and the data (lib/onboarding-data) and model
// (lib/hooks/use-onboarding-ai) areas. Screens import these names from here only, so the swap from
// the stubs below to the real modules is this one file.
//

import { useEffect, useState } from 'react';

import { observeFacts } from '@/lib/database/services/fact-service';
import {
    findActiveTrackedId,
    getTrackedStoryById,
    observeActive as observeActiveStories,
} from '@/lib/database/services/tracked-story-service';
import type { SetupStep } from '@/lib/setup/setup-store';
import { DEFAULT_KEEP_FOR, readKeepFor, type StoryKeepFor } from '@/lib/tracking/story-keep';

import { readOnboardingStep as readStoredStep } from '@/lib/onboarding-data/progress';

import { stepOfRow } from './onboarding-step';

// ── Data area (A) ─────────────────────────────────────────────────────────────

export { useOnboardingCounts, clearOnboardingStep, writeOnboardingStep } from '@/lib/onboarding-data/progress';
export {
    saveOnboardingCountry,
    followOnboardingStory,
    followedStoryId,
    unfollowOnboardingStory,
    saveOnboardingFact,
    factChoiceFor,
} from '@/lib/onboarding-data/answers';
export { isCountryStepFact } from '@/lib/onboarding-data/progress';
export { usePickSlots, writeSlot, type PickSlot } from '@/lib/onboarding-data/slots';
export { deleteFact } from '@/lib/database/services/fact-service';
export { startOnboardingBackgroundWork } from '@/lib/onboarding-data/background';
export { deleteTrackedStoryById, setStoryKeepFor } from '@/lib/tracking/track-actions';
export { STORY_KEEP_FOR_VALUES, type StoryKeepFor } from '@/lib/tracking/story-keep';

/** How long this followed story keeps its articles; a story not found reads as a new follow's default. */
export async function readStoryKeepFor(id: string): Promise<StoryKeepFor> {
    const row = await getTrackedStoryById(id);
    return row ? readKeepFor(row.keepFor) : DEFAULT_KEEP_FOR;
}

/** The followed story a follow answered 'already' for, by its search text, or by the article's story for a follow
 *  made from an article; null when none is active. Its name is the title the Stories list and the story page show. */
export async function findAlreadyFollowed(
    searchText: string,
    subject?: { articleId: string; stableClusterId?: string | null },
): Promise<{ id: string; name: string } | null> {
    const id =
        (await findActiveTrackedId({ searchText })) ??
        // The article follow's own duplicate check (trackStoryWithProposal), so the same story is found.
        (subject ? await findActiveTrackedId({ articleId: subject.articleId, stableClusterId: subject.stableClusterId ?? null, searchText }) : null);
    const row = id ? await getTrackedStoryById(id) : null;
    return row ? { id: row.id, name: row.llmHeadline ?? row.topicText ?? row.fallbackTitle ?? '' } : null;
}

export interface StoredFollow {
    id: string;
    label: string;
    /** The search text the follow was made with; null for a story followed from an article (old wizard). */
    search: string | null;
}

/** The reader's followed stories, oldest first: Follow's chips and checks are these, so a resume shows them. */
export function useStoredFollows(): StoredFollow[] {
    const [rows, setRows] = useState<StoredFollow[]>([]);
    useEffect(() => {
        const sub = observeActiveStories().subscribe((stories) =>
            setRows(
                [...stories]
                    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                    .map((s) => ({ id: s.id, label: s.fallbackTitle || s.topicText || s.llmHeadline || '', search: s.topicText })),
            ),
        );
        return () => sub.unsubscribe();
    }, []);
    return rows;
}

export interface StoredFact {
    id: string;
    /** Stored in English. */
    statement: string;
    attribute: string | null;
}

/** The reader's facts, oldest first: the fact pages read their saved answer and the idea chips skip what is saved. */
export function useStoredFacts(): StoredFact[] {
    return useReadFacts() ?? NONE;
}

const NONE: StoredFact[] = [];

/** `useStoredFacts`, null until the first read lands. */
export function useReadFacts(): StoredFact[] | null {
    const [rows, setRows] = useState<StoredFact[] | null>(null);
    useEffect(() => {
        const sub = observeFacts().subscribe((facts) =>
            setRows([...facts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((f) => ({ id: f.id, statement: f.statement, attribute: f.questionnaireAttribute ?? null }))),
        );
        return () => sub.unsubscribe();
    }, []);
    return rows;
}

/** The page to open: the stored one, an older build's id mapped to this build's pages. */
export async function readOnboardingStep(): Promise<SetupStep> {
    return stepOfRow(await readStoredStep((row): row is string => true));
}

export { useOnboardingNews } from '@/lib/onboarding-data/use-onboarding-news';
export type { OnboardingCard, OnboardingNewsGroup } from '@/lib/onboarding-data/news-groups';
export type OnboardingNews = ReturnType<typeof import('@/lib/onboarding-data/use-onboarding-news').useOnboardingNews>;

// ── Model area (B) ────────────────────────────────────────────────────────────
// The tasks live in mera-news-client's lib/onboarding-ai; the app's hooks wrap them. With no debounce
// given, useOnboardingSuggest waits 500 ms in the cloud and 900 ms on device (decision 9).

export {
    cleanFact,
    completeFollow,
    followPool,
    namesFromPool,
    suggestFollowIdeas,
    suggestHotStories,
    useFactTopicSuggestions,
    useOnboardingModelReach,
    useOnboardingSuggest,
    warmOnboardingModels,
    warmWorldStories,
    type FactTopics,
    type FactVersion,
    type FollowIdea,
    type FollowSuggestion,
    type ModelReach,
    type OnboardingCallOptions,
    type OnboardingCountry,
    type PoolHeadline,
    type SuggestState,
} from '@/lib/hooks/use-onboarding-ai';
