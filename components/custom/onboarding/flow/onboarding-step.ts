// The onboarding pages and what a reader needs before the news page after an ask is allowed to show
// (owner, v3): country, one follow and one fact are required; the second follow and fact are
// optional, and only follow2, fact2 and Sources have Skip. Pure: the saved counts come from
// lib/onboarding-data/progress.ts, which also owns the `onboarding_step` row.

import type { OnboardingCounts } from '@/lib/onboarding-data/progress';

export type { OnboardingCounts };

export const ONBOARDING_STEPS = [
    'world',
    'country',
    'countryNews',
    'followIntro',
    'follow1',
    'follow1News',
    'follow2',
    'follow2News',
    'factsIntro',
    'fact1',
    'fact1News',
    'fact2',
    'fact2News',
    'recap',
    'sources',
    'notifications',
] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
/** Screens with one message and a button, not counted in the dots. */
export const MESSAGE_STEPS = ['followIntro', 'factsIntro', 'recap'] as const;
export type MessageStepId = (typeof MESSAGE_STEPS)[number];

export const MIN_FOLLOWS = 1;
export const MIN_FACTS = 1;

/** The 7 dots: each ask page and the news page after it share one. */
const DOT: Partial<Record<OnboardingStepId, number>> = {
    world: 1,
    country: 2,
    countryNews: 2,
    follow1: 3,
    follow1News: 3,
    follow2: 4,
    follow2News: 4,
    fact1: 5,
    fact1News: 5,
    fact2: 6,
    fact2News: 6,
    sources: 7,
    notifications: 7,
};
export const DOT_COUNT = 7;

export function isMessageStep(step: OnboardingStepId): step is MessageStepId {
    return (MESSAGE_STEPS as readonly string[]).includes(step);
}

/** 1 to 7 on a page with dots, null on a message screen. */
export function dotNumber(step: OnboardingStepId): number | null {
    return DOT[step] ?? null;
}

/** A news page whose answer is missing reads as its ask page; every other page is itself. */
export function resolveStep(step: OnboardingStepId, counts: OnboardingCounts): OnboardingStepId {
    switch (step) {
        case 'countryNews':
            return counts.country ? step : 'country';
        case 'follow1News':
            return counts.follows >= 1 ? step : 'follow1';
        case 'follow2News':
            return counts.follows >= 2 ? step : 'follow2';
        case 'fact1News':
            return counts.facts >= 1 ? step : 'fact1';
        case 'fact2News':
            return counts.facts >= 2 ? step : 'fact2';
        default:
            return step;
    }
}

export function nextStep(step: OnboardingStepId): OnboardingStepId | null {
    return ONBOARDING_STEPS[ONBOARDING_STEPS.indexOf(step) + 1] ?? null;
}

/** Where Skip leads: an ask page skips its own news page; any other page skips to the next page. */
export function skipStep(step: OnboardingStepId): OnboardingStepId | null {
    switch (step) {
        case 'country':
            return 'followIntro';
        case 'follow1':
            return 'follow2';
        case 'follow2':
            return 'factsIntro';
        case 'fact1':
            return 'fact2';
        case 'fact2':
            return 'recap';
        case 'sources':
            return 'notifications';
        default:
            return nextStep(step);
    }
}

/** The page Back goes to: the list order, skipping a news page whose answer is gone; null at the first page. */
export function previousStep(step: OnboardingStepId, counts: OnboardingCounts): OnboardingStepId | null {
    const i = ONBOARDING_STEPS.indexOf(step);
    return i > 0 ? resolveStep(ONBOARDING_STEPS[i - 1], counts) : null;
}

/** Where a reader with no usable stored step starts: the world news when nothing is saved (Meet Mera is the sign-in screen now), else the first unmet minimum. */
export function firstUnmetStep(counts: OnboardingCounts): OnboardingStepId {
    if (!counts.country && counts.follows === 0 && counts.facts === 0 && counts.sources === 0) return 'world';
    if (!counts.country) return 'country';
    if (counts.follows < MIN_FOLLOWS) return 'followIntro';
    return counts.facts < MIN_FACTS ? 'factsIntro' : 'sources';
}

export function isOnboardingStepId(value: unknown): value is OnboardingStepId {
    return typeof value === 'string' && (ONBOARDING_STEPS as readonly string[]).includes(value);
}
