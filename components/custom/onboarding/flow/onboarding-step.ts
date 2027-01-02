// The setup questions, their order and their dots. Every one can be passed: nothing here is required.
// Mera AI's page shows to everyone, Profile only with Mera AI, and the Feed only once there is a fact to fill it.
// Pure: the saved counts come from lib/onboarding-data/progress.ts, which also owns the `onboarding_step` row.

import type { UserPersona } from '@/lib/account-service';
import type { OnboardingCounts } from '@/lib/onboarding-data/progress';
import type { SetupStep } from '@/lib/setup/setup-store';
import type { MeraAi } from '@/lib/subscription/use-mera-ai';

export type { OnboardingCounts };

export const ONBOARDING_STEPS: readonly SetupStep[] = ['live', 'trust', 'follow', 'trial', 'facts', 'feed', 'notifications', 'ending'];

/** Ids an older build stored: a reader who updates in the middle of the old setup goes on from here. */
const OLD_STEPS = new Map<string, SetupStep>([
    ['world', 'live'],
    ['country', 'live'],
    ['alsoRead', 'trust'],
    ['sources', 'trust'],
    ['followIntro', 'follow'],
    ['follow1', 'follow'],
    ['follow2', 'follow'],
    ['explorePage', 'follow'],
    ['storiesPage', 'trial'],
    ['profilePage', 'notifications'],
]);

/** How many dots this question shows: Profile and the Feed have one only with Mera AI, on, unread or `canTurnOn`
 *  (free days on offer, or a plan under the reader's own Off). A reader with no fact keeps the Feed's dot, passed
 *  by, so the count never changes with what they add. A reminder already on has none but while it shows. */
export function dotCount(step: SetupStep, ai: MeraAi, canTurnOn: boolean, reminded = false): number {
    if (step === 'notifications') return ai === 'off' ? 4 : 6;
    const long = step === 'facts' || step === 'feed' || ai !== 'off' || canTurnOn;
    return (long ? 6 : 4) - (reminded ? 1 : 0);
}

/** 1 to `pages`, null on the two full pages. */
export function dotNumber(step: SetupStep, pages: number): number | null {
    const dotted: readonly SetupStep[] = ['live', 'trust', 'follow', ...(pages > 4 ? (['facts', 'feed'] as const) : []), 'notifications'];
    return dotted.indexOf(step) + 1 || null;
}

/** The reminder is on with its hours: a second run has nothing to ask about it. */
export const isReminded = (persona: UserPersona | null): boolean => !!persona?.notificationsEnabled && !!persona.preferredNotificationWindow?.length;

/** What this reader has: it decides which questions are passed over. */
export interface StepContext {
    /** Mera AI is on. */
    ai: boolean;
    /** At least one fact is saved. */
    fact: boolean;
    /** A second run with the reminder already on: nothing to ask. */
    reminded?: boolean;
}

function passedOver(step: SetupStep, c: StepContext): boolean {
    return (step === 'facts' && !c.ai) || (step === 'feed' && !(c.ai && c.fact)) || (step === 'notifications' && !!c.reminded);
}

function neighbour(step: SetupStep, by: 1 | -1, c: StepContext): SetupStep | null {
    let at = ONBOARDING_STEPS.indexOf(step) + by;
    while (ONBOARDING_STEPS[at] && passedOver(ONBOARDING_STEPS[at], c)) at += by;
    return ONBOARDING_STEPS[at] ?? null;
}

/** Where Continue leads; null at the last page. */
export function nextStep(step: SetupStep, c: StepContext): SetupStep | null {
    return neighbour(step, 1, c);
}

/** Where Back leads; null at the first page. */
export function previousStep(step: SetupStep, c: StepContext): SetupStep | null {
    return neighbour(step, -1, c);
}

/** The page a stored row opens: this build's own, an older build's nearest one, else the first. */
export function stepOfRow(row: string | null): SetupStep {
    if ((ONBOARDING_STEPS as readonly (string | null)[]).includes(row)) return row as SetupStep;
    return OLD_STEPS.get(row ?? '') ?? 'live';
}
