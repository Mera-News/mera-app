// The one seam between the onboarding screens and the data (lib/onboarding-data) and model
// (lib/hooks/use-onboarding-ai) areas. Screens import these names from here only, so the swap from
// the stubs below to the real modules is this one file.
//
// shortcut: useOnboardingNews and the model area are typed stubs until use-onboarding-news (A3) and
// lib/hooks/use-onboarding-ai (B3) land; replace each with a re-export from its real module then.

import { useEffect, useState } from 'react';

import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import type { Place } from '@/lib/mera-harness';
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
// Signatures as mera-news-client's lib/onboarding-ai has them; the app imports them once B6 pins it.

export type ModelReach = 'cloud' | 'device' | 'none';
export interface OnboardingCallOptions {
    language: string;
    signal?: AbortSignal;
}
/** `name` is English, for prompts; `code` is ISO alpha-2. */
export interface OnboardingCountry {
    code: string;
    name: string;
}
export type MeraPlace = { name: string; kind: string; city: Place };
export type FactVersion = { display: string; statement: string; skillId: string };
export type FollowSuggestion = { label: string; search: string; own?: true };

export function warmOnboardingModels(): void {}

export function useOnboardingModelReach(): ModelReach {
    return 'none';
}

export interface SuggestState<T> {
    data: T | null;
    loading: boolean;
    skipped: boolean;
}

/** Debounced, aborted on new input and unmount; `input` null means no call. */
export function useOnboardingSuggest<I, T>(
    _run: (input: I, opts: OnboardingCallOptions) => Promise<T | null>,
    _input: I | null,
    _opts: { debounceMs: number; minChars: number },
): SuggestState<T> {
    return { data: null, loading: false, skipped: true };
}

export async function suggestFollowHints(
    _input: { country: OnboardingCountry; headlines: readonly string[] },
    _opts: OnboardingCallOptions,
): Promise<string[] | null> {
    return null;
}

export async function completeFollow(
    _input: { typed: string; country: OnboardingCountry; picked: readonly string[] },
    _opts: OnboardingCallOptions,
): Promise<FollowSuggestion[] | null> {
    return null;
}

export async function suggestFactHints(
    _input: { country: OnboardingCountry; place?: string | null },
    _opts: OnboardingCallOptions,
): Promise<string[] | null> {
    return null;
}

export async function suggestPlaces(
    _input: { typed: string; country: OnboardingCountry },
    _opts: OnboardingCallOptions,
): Promise<MeraPlace[] | null> {
    return null;
}

export async function cleanFact(
    _input: { typed: string; country: OnboardingCountry; place?: string | null },
    _opts: OnboardingCallOptions,
): Promise<FactVersion[] | null> {
    return null;
}

export interface FactTopics {
    topics: { id: string; text: string }[];
    status: 'loading' | 'ready' | 'error';
    remove(id: string): void;
    addOwn(text: string): void;
    suggestMore(): void;
}

export function useFactTopicSuggestions(_factId: string | null): FactTopics {
    return { topics: [], status: 'ready', remove: () => undefined, addOwn: () => undefined, suggestMore: () => undefined };
}
