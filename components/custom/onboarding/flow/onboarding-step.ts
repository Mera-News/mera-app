// The setup pages, their order and their dots. Every page can be passed: nothing here is required.
// Setup collects no facts (a fact is added once Mera AI is on, see onboarding-landing.ts). Pure: the
// saved counts come from lib/onboarding-data/progress.ts, which also owns the `onboarding_step` row.

import type { OnboardingCounts } from '@/lib/onboarding-data/progress';

export type { OnboardingCounts };

export const ONBOARDING_STEPS = ['live', 'alsoRead', 'trust', 'explorePage', 'follow', 'storiesPage', 'trial', 'notifications'] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];

/** Ids an older build stored: a reader who updates in the middle of the old setup goes on from here. */
const OLD_STEPS = new Map<string, OnboardingStepId>([
    ['world', 'live'],
    ['country', 'live'],
    ['sources', 'trust'],
    ['followIntro', 'follow'],
    ['follow1', 'follow'],
    ['follow2', 'follow'],
]);

/** One dot per page with a top bar; the two "lives here" pages and the trial offer have none. */
const DOTTED: readonly OnboardingStepId[] = ['live', 'alsoRead', 'trust', 'follow', 'notifications'];
export const DOT_COUNT = DOTTED.length;

/** 1 to DOT_COUNT, null on a page without the top bar. */
export function dotNumber(step: OnboardingStepId): number | null {
    return DOTTED.indexOf(step) + 1 || null;
}

/** The neighbour in the list; the Stories page is passed over while no story is followed, the trial page
 *  while the reader has no trial to be offered. */
function neighbour(step: OnboardingStepId, by: 1 | -1, follows: number, trial: boolean): OnboardingStepId | null {
    let at = ONBOARDING_STEPS.indexOf(step) + by;
    while ((ONBOARDING_STEPS[at] === 'storiesPage' && follows === 0) || (ONBOARDING_STEPS[at] === 'trial' && !trial)) at += by;
    return ONBOARDING_STEPS[at] ?? null;
}

/** Where Continue and Skip lead; null at the last page. */
export function nextStep(step: OnboardingStepId, follows: number, trial = false): OnboardingStepId | null {
    return neighbour(step, 1, follows, trial);
}

/** Where Back leads; null at the first page. */
export function previousStep(step: OnboardingStepId, follows: number, trial = false): OnboardingStepId | null {
    return neighbour(step, -1, follows, trial);
}

/** The page a stored row opens: this build's own, an older build's nearest one, else the first. */
export function stepOfRow(row: string | null): OnboardingStepId {
    if ((ONBOARDING_STEPS as readonly (string | null)[]).includes(row)) return row as OnboardingStepId;
    return OLD_STEPS.get(row ?? '') ?? 'live';
}
