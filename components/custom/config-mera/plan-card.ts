// What the Settings plan card shows and what its one button does. Pure. It lives here, not in
// lib/algorithms/plan-display.ts: `@/lib/*` resolves mera-news-client first, and the client owns a
// file of that name, so an app file at that path is never loaded.
import type { PlanTier } from '@/lib/algorithms/plan-display';

export type PlanCardButton = 'tryFree' | 'subscribe' | 'seePlans';

export interface PlanCardInput {
    /** False until billing answered: nothing is named and the button is the plain plans door. */
    loaded: boolean;
    /** The paid tier `resolvePlanDisplay` names (store or server), null for Free. */
    paidTier: PlanTier | null;
    /** A paid plan holds: the store proves it, or the server reports a paid period. The server also answers `individual` for a trial, which is not this. */
    paid: boolean;
    /** The running trial's end (ISO), if any. */
    trialEndsAt: string | null;
    /** The server's offer; null while enforcement is off or the server is old. */
    trialOffer: { eligible: boolean; days: number; endsAt: string | null } | null;
    now: number;
}

export interface PlanCardState {
    plan: 'free' | 'individual' | 'professional' | null;
    button: PlanCardButton;
    /** Set only while a trial is running: the card's second line. */
    trialEndsAt: string | null;
}

export function planCardAction(i: PlanCardInput): PlanCardState {
    if (!i.loaded) return { plan: null, button: 'seePlans', trialEndsAt: null };
    const ends = i.trialEndsAt ? Date.parse(i.trialEndsAt) : NaN;
    const trialRunning = Number.isFinite(ends) && ends > i.now;
    const paidTier = i.paidTier === 'individual' || i.paidTier === 'professional' ? i.paidTier : null;
    if (paidTier && (i.paid || !trialRunning)) return { plan: paidTier, button: 'seePlans', trialEndsAt: null };
    if (trialRunning) return { plan: 'individual', button: 'seePlans', trialEndsAt: i.trialEndsAt };
    // Free, legacy Starter included.
    const button: PlanCardButton = !i.trialOffer ? 'seePlans' : i.trialOffer.eligible ? 'tryFree' : 'subscribe';
    return { plan: 'free', button, trialEndsAt: null };
}
