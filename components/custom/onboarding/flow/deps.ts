// The one seam between the onboarding screens and the data (lib/onboarding-data) and model
// (lib/hooks/use-onboarding-ai) areas. Screens import these names from here only, so the swap from
// the stubs below to the real modules is this one file.
//
// shortcut: useOnboardingNews is a typed stub until use-onboarding-news (A3) lands; replace it with a
// re-export from its real module then.

import { useEffect, useState } from 'react';

import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

import { readOnboardingStep as readStoredStep } from '@/lib/onboarding-data/progress';

import { isOnboardingStepId, type OnboardingStepId } from './onboarding-step';

// ── Data area (A) ─────────────────────────────────────────────────────────────

export { useOnboardingCounts, clearOnboardingStep, writeOnboardingStep } from '@/lib/onboarding-data/progress';
export { saveOnboardingCountry, followOnboardingStory, unfollowOnboardingStory, saveOnboardingFact } from '@/lib/onboarding-data/answers';
export { startOnboardingBackgroundWork } from '@/lib/onboarding-data/background';
export { deleteTrackedStoryById } from '@/lib/tracking/track-actions';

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

/** The stored step, validated against this build's steps (an unknown row reads as none). */
export function readOnboardingStep(): Promise<OnboardingStepId | null> {
    return readStoredStep(isOnboardingStepId);
}

/** World and country groups show server headlines; follow, sources and fact groups show stored Feed rows. */
export type OnboardingCard =
    | { kind: 'headline'; article: NewsArticle }
    | { kind: 'row'; suggestion: ForYouSuggestion; starred?: boolean }
    /** The why text is `suggestion.reason`. */
    | { kind: 'fact'; suggestion: ForYouSuggestion; why: 'reading' | 'writing' | 'done' | 'timedOut'; leaving?: boolean };

export type OnboardingNewsGroup = {
    key: string;
    kind: 'world' | 'country' | 'follow' | 'fact' | 'sources';
    /** Country name, story label or fact statement the heading names. */
    subject?: string;
    status: 'loading' | 'ready' | 'empty' | 'offline' | 'error';
    cards: OnboardingCard[];
    createdAt: number;
};

export interface OnboardingNews {
    groups: OnboardingNewsGroup[];
    anyLoading: boolean;
    retry(): void;
    shownHeadlineTitles(kind?: 'world' | 'country'): string[];
}

export function useOnboardingNews(): OnboardingNews {
    return { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
}

// ── Model area (B) ────────────────────────────────────────────────────────────
// The tasks live in mera-news-client's lib/onboarding-ai; the app's hooks wrap them. With no debounce
// given, useOnboardingSuggest waits 500 ms in the cloud and 900 ms on device (decision 9).

export {
    cleanFact,
    completeFollow,
    suggestFactHints,
    suggestFollowHints,
    suggestPlaces,
    useFactTopicSuggestions,
    useOnboardingModelReach,
    useOnboardingSuggest,
    warmOnboardingModels,
    type FactTopics,
    type FactVersion,
    type FollowSuggestion,
    type ModelReach,
    type OnboardingCallOptions,
    type OnboardingCountry,
    type SuggestState,
} from '@/lib/hooks/use-onboarding-ai';
export type { PlaceSuggestion as MeraPlace } from '@/lib/onboarding-ai';
