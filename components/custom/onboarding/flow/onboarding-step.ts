// The setup pages, their order and their dots. Every page can be passed: nothing here is required.
// The facts and Profile pages are only for a reader with Mera AI on. Pure: the saved counts come from
// lib/onboarding-data/progress.ts, which also owns the `onboarding_step` row.

import type { OnboardingCounts } from '@/lib/onboarding-data/progress';

export type { OnboardingCounts };

export const ONBOARDING_STEPS = ['live', 'trust', 'explorePage', 'follow', 'storiesPage', 'trial', 'facts', 'profilePage', 'notifications', 'ending'] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];

/** Ids an older build stored: a reader who updates in the middle of the old setup goes on from here. */
const OLD_STEPS = new Map<string, OnboardingStepId>([
    ['world', 'live'],
    ['country', 'live'],
    ['alsoRead', 'trust'],
    ['sources', 'trust'],
    ['followIntro', 'follow'],
    ['follow1', 'follow'],
    ['follow2', 'follow'],
]);

/** One dot per page with a top bar; the revealed pages, the trial offer and the ending have none. */
const dotted = (ai: boolean): readonly OnboardingStepId[] => ['live', 'trust', 'follow', ...(ai ? (['facts'] as const) : []), 'notifications'];
export const dotCount = (ai: boolean): number => dotted(ai).length;

/** 1 to `dotCount`, null on a page without the top bar. */
export function dotNumber(step: OnboardingStepId, ai: boolean): number | null {
    return dotted(ai).indexOf(step) + 1 || null;
}

/** What this reader has: it decides which pages are passed over. */
export interface StepContext {
    follows: number;
    /** The Mera AI page shows: a trial is on offer, or Mera AI is on and was not started on that page. */
    trial: boolean;
    /** Mera AI is on. */
    ai: boolean;
    /** Any fact, the home one too. */
    hasFacts: boolean;
}

function passedOver(step: OnboardingStepId, c: StepContext): boolean {
    if (step === 'storiesPage') return c.follows === 0;
    if (step === 'trial') return !c.trial;
    if (step === 'facts') return !c.ai;
    return step === 'profilePage' && !(c.ai && c.hasFacts);
}

function neighbour(step: OnboardingStepId, by: 1 | -1, c: StepContext): OnboardingStepId | null {
    let at = ONBOARDING_STEPS.indexOf(step) + by;
    while (ONBOARDING_STEPS[at] && passedOver(ONBOARDING_STEPS[at], c)) at += by;
    return ONBOARDING_STEPS[at] ?? null;
}

/** Where Continue and Skip lead; null at the last page. */
export function nextStep(step: OnboardingStepId, c: StepContext): OnboardingStepId | null {
    return neighbour(step, 1, c);
}

/** Where Back leads; null at the first page. */
export function previousStep(step: OnboardingStepId, c: StepContext): OnboardingStepId | null {
    return neighbour(step, -1, c);
}

/** The page a stored row opens: this build's own, an older build's nearest one, else the first. */
export function stepOfRow(row: string | null): OnboardingStepId {
    if ((ONBOARDING_STEPS as readonly (string | null)[]).includes(row)) return row as OnboardingStepId;
    return OLD_STEPS.get(row ?? '') ?? 'live';
}
