// Does the account that just signed in already pay for a plan? Asked once, by the
// launch gate, on a device that has never opened the wizard: a paying reader is
// offered Welcome back (restore a backup, skip the wizard) instead.
//
// iOS reinstall mints a NEW account, so the plan arrives only through the owed
// store sync inside `loginRevenueCat` (RevenueCat's tier). Android reinstall
// resumes the SAME account, so the server's billing already says paid. Both go
// through `startEntitlementWarmup`, the calls the gate fired anyway: no second
// RevenueCat login.
//
// Paid means a store plan: RevenueCat's tier, or the server's tier with a store
// entitlement behind it (`serverPaid`). A running trial or a launch grant reads
// `individual` with no entitlement, and is not a returning payer.
//
// Bounded and fail-open: offline, past the wait, or on any error the answer is
// null and the reader gets the wizard as before. It never blocks launch.

import { useNetworkStore } from '@/lib/stores/network-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { startEntitlementWarmup } from '@/lib/subscription/onboarding-paywall';

export type ReturningPlan = 'individual' | 'professional';

/** The gate's longest wait for an answer, behind the launch logo. */
export const RETURNING_PLAN_WAIT_MS = 5_000;

const isPaidTier = (t: string | null): t is ReturningPlan => t === 'individual' || t === 'professional';

export function paidPlanOf(s: { tier: string | null; serverTier: string | null; serverPaid: boolean | null }): ReturningPlan | null {
  if (isPaidTier(s.tier)) return s.tier;
  if (isPaidTier(s.serverTier) && s.serverPaid === true) return s.serverTier;
  return null;
}

// The gate's effect re-runs when the session atom settles mid-wait: the re-run shares this
// wait (and its deadline) instead of a second warmup and RevenueCat login. Cleared on settle.
let inFlight: { userId: string; answer: Promise<ReturningPlan | null> } | null = null;

/** Fires the entitlement warmup and waits (bounded) for a paid plan. Never rejects. */
export function awaitReturningPlan(userId: string, waitMs = RETURNING_PLAN_WAIT_MS): Promise<ReturningPlan | null> {
  if (inFlight?.userId === userId) return inFlight.answer;
  const answer = detect(userId, waitMs);
  const entry = { userId, answer };
  inFlight = entry;
  void answer.then(() => {
    if (inFlight === entry) inFlight = null;
  });
  return answer;
}

function detect(userId: string, waitMs: number): Promise<ReturningPlan | null> {
  let warmup: Promise<void>;
  try {
    warmup = startEntitlementWarmup(userId);
  } catch {
    return Promise.resolve(null);
  }
  if (!useNetworkStore.getState().isConnected) return Promise.resolve(null);

  return new Promise<ReturningPlan | null>((resolve) => {
    let unsubscribe = () => {};
    const timer = setTimeout(() => finish(null), waitMs);
    function finish(plan: ReturningPlan | null) {
      clearTimeout(timer);
      unsubscribe();
      resolve(plan);
    }
    const now = () => paidPlanOf(useSubscriptionStore.getState());
    // The first paid answer wins at once; otherwise the answer once both calls settle.
    unsubscribe = useSubscriptionStore.subscribe(() => {
      const plan = now();
      if (plan) finish(plan);
    });
    const plan = now();
    if (plan) return finish(plan);
    warmup.then(
      () => finish(now()),
      () => finish(null),
    );
  });
}
