// The onboarding steps and what each needs before the reader may move on (owner, decision 7):
// country required, Follow 3, Facts 3 (the place fact counts), Sources skippable, no skip for the
// whole flow. Pure: the saved counts come from lib/onboarding-data/progress.ts, which also owns the
// `onboarding_step` row.

import type { OnboardingCounts } from '@/lib/onboarding-data/progress';

export type { OnboardingCounts };

export const ONBOARDING_STEPS = ['meet', 'country', 'followIntro', 'follow', 'factsIntro', 'facts', 'sourcesIntro', 'sources', 'notifications'] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
/** Screens with one message and a button, not counted as questions (no dots). */
export const MESSAGE_STEPS = ['meet', 'followIntro', 'factsIntro', 'sourcesIntro'] as const;
export type MessageStepId = (typeof MESSAGE_STEPS)[number];
/** The question steps: the five dots of the top bar. */
export type QuestionStepId = Exclude<OnboardingStepId, MessageStepId>;
const QUESTION_STEPS: readonly QuestionStepId[] = ['country', 'follow', 'facts', 'sources', 'notifications'];

export function isMessageStep(step: OnboardingStepId): step is MessageStepId {
    return (MESSAGE_STEPS as readonly string[]).includes(step);
}

export const MIN_FOLLOWS = 3;
export const MIN_FACTS = 3;

/** How many more answers the step needs before Next; 0 when it may move on. */
export function stillNeeded(step: OnboardingStepId, counts: OnboardingCounts): number {
    switch (step) {
        case 'country':
            return counts.country ? 0 : 1;
        case 'follow':
            return Math.max(0, MIN_FOLLOWS - counts.follows);
        case 'facts':
            return Math.max(0, MIN_FACTS - counts.facts);
        default:
            return 0;
    }
}

export function canAdvance(step: OnboardingStepId, counts: OnboardingCounts): boolean {
    return stillNeeded(step, counts) === 0;
}

export function nextStep(step: OnboardingStepId): OnboardingStepId | null {
    return ONBOARDING_STEPS[ONBOARDING_STEPS.indexOf(step) + 1] ?? null;
}

/** The step Back goes to (Follow's, Facts' and Sources' go to their message screens); null at Meet Mera, where Back does nothing (decision 17). */
export function previousStep(step: OnboardingStepId): OnboardingStepId | null {
    const i = ONBOARDING_STEPS.indexOf(step);
    return i > 0 ? ONBOARDING_STEPS[i - 1] : null;
}

/** 1 to 5 on the question steps, null on a message screen. */
export function questionNumber(step: OnboardingStepId): number | null {
    const i = QUESTION_STEPS.indexOf(step as QuestionStepId);
    return i >= 0 ? i + 1 : null;
}

export const QUESTION_COUNT = QUESTION_STEPS.length;

/**
 * Where a reader with no stored step starts (decision 3): Meet Mera when nothing is saved yet, else
 * the first question whose minimum is unmet (a reader mid-way through the old wizard keeps what they
 * saved), else Sources, the first step without one.
 */
export function firstUnmetStep(counts: OnboardingCounts): OnboardingStepId {
    const nothingSaved = !counts.country && counts.follows === 0 && counts.facts === 0 && counts.sources === 0;
    if (nothingSaved) return 'meet';
    const unmet = (['country', 'follow', 'facts'] as const).find((s) => !canAdvance(s, counts)) ?? 'sources';
    // A reader with nothing yet on Follow or Facts meets that step's message first.
    if (unmet === 'follow' && counts.follows === 0) return 'followIntro';
    return unmet === 'facts' && counts.facts === 0 ? 'factsIntro' : unmet;
}

export function isOnboardingStepId(value: unknown): value is OnboardingStepId {
    return typeof value === 'string' && (ONBOARDING_STEPS as readonly string[]).includes(value);
}
