// The onboarding pages and what a reader needs before the news page after an ask is allowed to show:
// a country and one follow are required; follow2 and Sources have Skip. Onboarding collects no facts
// (a fact is added once Mera AI is on, see the landing in lib/onboarding-landing.ts). Pure: the saved
// counts come from lib/onboarding-data/progress.ts, which also owns the `onboarding_step` row.

import type { OnboardingCounts } from '@/lib/onboarding-data/progress';

export type { OnboardingCounts };

export const ONBOARDING_STEPS = ['world', 'country', 'followIntro', 'follow1', 'follow2', 'sources', 'notifications'] as const;
export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
/** Screens with one message and a button, not counted in the dots. */
export const MESSAGE_STEPS = ['followIntro'] as const;
export type MessageStepId = (typeof MESSAGE_STEPS)[number];

export const MIN_FOLLOWS = 1;

/** The 5 dots: each ask page and the news page after it share one. */
const DOT: Partial<Record<OnboardingStepId, number>> = {
    world: 1,
    country: 2,
    follow1: 3,
    follow2: 4,
    sources: 5,
    notifications: 5,
};
export const DOT_COUNT = 5;

export function isMessageStep(step: OnboardingStepId): step is MessageStepId {
    return (MESSAGE_STEPS as readonly string[]).includes(step);
}

/** 1 to 7 on a page with dots, null on a message screen. */
export function dotNumber(step: OnboardingStepId): number | null {
    return DOT[step] ?? null;
}

export function nextStep(step: OnboardingStepId): OnboardingStepId | null {
    return ONBOARDING_STEPS[ONBOARDING_STEPS.indexOf(step) + 1] ?? null;
}

/** Where Skip leads: an ask page skips its own answer. */
export function skipStep(step: OnboardingStepId): OnboardingStepId | null {
    switch (step) {
        case 'country':
            return 'followIntro';
        case 'follow1':
            return 'follow2';
        default:
            return nextStep(step);
    }
}

/** The page Back goes to: the list order; null at the first page. */
export function previousStep(step: OnboardingStepId): OnboardingStepId | null {
    const i = ONBOARDING_STEPS.indexOf(step);
    return i > 0 ? ONBOARDING_STEPS[i - 1] : null;
}

/** Where a reader with no usable stored step starts: the world news when nothing is saved (Meet Mera is the sign-in screen now), else the first unmet minimum. */
export function firstUnmetStep(counts: OnboardingCounts): OnboardingStepId {
    if (!counts.country && counts.follows === 0 && counts.facts === 0 && counts.sources === 0) return 'world';
    if (!counts.country) return 'country';
    return counts.follows < MIN_FOLLOWS ? 'followIntro' : 'sources';
}

export function isOnboardingStepId(value: unknown): value is OnboardingStepId {
    return typeof value === 'string' && (ONBOARDING_STEPS as readonly string[]).includes(value);
}
