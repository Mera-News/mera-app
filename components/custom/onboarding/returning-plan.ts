// What does a returning reader have? Asked once, by the launch gate, on a device
// that has never opened the wizard: a paid plan or a reachable backup opens
// Welcome back (restore a backup, skip the wizard) instead.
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
// One limit for both questions, and fail-open: a paid plan answers at once; with
// no plan the backup is waited for; a backup found first waits for the plan, so
// the title is right. Offline, past the limit or on any error the answer is
// "none". It never blocks launch.

import { newestReachableBackup, type ReachableBackup } from '@/components/custom/backup/newestReachableBackup';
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

export type Returning = { plan: ReturningPlan | null; backup: ReachableBackup | null };

// The gate's effect re-runs when the session atom settles mid-wait: the re-run shares this
// wait (and its deadline) instead of a second warmup and RevenueCat login. Cleared on settle.
let inFlight: { userId: string; answer: Promise<Returning> } | null = null;

/** Fires the entitlement warmup and waits (bounded) for a paid plan and a backup. Never rejects. */
export function awaitReturning(userId: string, waitMs = RETURNING_PLAN_WAIT_MS): Promise<Returning> {
  if (inFlight?.userId === userId) return inFlight.answer;
  const answer = detect(userId, waitMs);
  const entry = { userId, answer };
  inFlight = entry;
  void answer.then(() => {
    if (inFlight === entry) inFlight = null;
  });
  return answer;
}

function detect(userId: string, waitMs: number): Promise<Returning> {
  let warmup: Promise<void>;
  try {
    warmup = startEntitlementWarmup(userId);
  } catch {
    warmup = Promise.resolve();
  }
  // Offline a restore cannot run either.
  if (!useNetworkStore.getState().isConnected) return Promise.resolve({ plan: null, backup: null });

  return new Promise<Returning>((resolve) => {
    let planSettled = false;
    /** undefined until the listing answers. */
    let backup: ReachableBackup | null | undefined;
    let done = false;
    let unsubscribe = () => {};
    const now = () => paidPlanOf(useSubscriptionStore.getState());
    const timer = setTimeout(finish, waitMs);
    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsubscribe();
      resolve({ plan: now(), backup: backup ?? null });
    }
    // A paid plan wins at once; without one both answers are waited for.
    function check() {
      if (now() || (planSettled && backup !== undefined)) finish();
    }
    unsubscribe = useSubscriptionStore.subscribe(check);
    const planDone = () => {
      planSettled = true;
      check();
    };
    warmup.then(planDone, planDone);
    void newestReachableBackup(() => done).then((found) => {
      backup = found;
      check();
    });
    check();
  });
}
