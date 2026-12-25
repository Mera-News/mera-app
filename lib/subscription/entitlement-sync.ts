// Pulls the server's `userBilling` snapshot into the subscription store.
//
// The server is the source of truth for tier; RevenueCat is only an optimistic
// mirror. Everything that could plausibly have changed a user's entitlement
// calls this: app foreground, login, a completed purchase, and a 402 from a
// guarded query.

import {
    fetchUserBilling,
    fetchUserBillingLapseState,
    fetchUserReading,
} from '@/lib/billing-service';
import { syncPlanPromo } from './plan-promo';
import { fetchReadingPlans } from '@/lib/subscription/reading-plans';
import { syncRevenueCatAttributes } from '@/lib/revenuecat';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { rememberLastKnownTier } from '@/lib/subscription/last-known-tier';

/**
 * Foreground fires on every app-switch, and several surfaces may ask at once.
 * One fetch a minute is plenty for a value that only changes on a purchase or a
 * webhook — `force` exists for the moments where the value is expected to have
 * just changed and waiting out the window would show the user stale state.
 */
const MIN_INTERVAL_MS = 60_000;

// Unset, NOT `Date.now()`. Seeding this at module load would make the very
// first call — the foreground task firing at cold start — debounce itself out,
// leaving `aiAccess` at 'unknown' for the first minute of every launch.
let lastSyncAt: number | null = null;
let inFlight: Promise<void> | null = null;
/** Only the newest run writes its answer: an older one may have been asked before a purchase or trial. */
let generation = 0;

/** A newer billing answer is in (a confirmed purchase): runs still out must not write theirs. */
export function supersedeEntitlementSync(): void {
    generation++;
    inFlight = null;
}

export interface SyncEntitlementOptions {
    /** Bypass the 60s debounce. Use after login, purchase, or a 402. */
    force?: boolean;
}

/**
 * Fetch billing and push it into the store. Never throws and never rejects —
 * `fetchUserBilling` already swallows and reports its own errors, and every
 * caller fires this without awaiting.
 */
export async function syncEntitlement(
    opts: SyncEntitlementOptions = {},
): Promise<void> {
    if (!opts.force) {
        if (inFlight) return inFlight;
        if (lastSyncAt !== null && Date.now() - lastSyncAt < MIN_INTERVAL_MS) return;
    }

    // Declared apart from its assignment: the run's own `finally` reads it.
    let run!: Promise<void>;
    const mine = ++generation;
    run = (async () => {
        try {
            // Not awaited: the live chat switch never delays the entitlement. Required at call
            // time so this module's import graph stays as it is.
            void (require('@/lib/subscription/live-chat') as typeof import('@/lib/subscription/live-chat'))
                .refreshFreeLiveChat();
            // Two queries, on purpose — see fetchUserBillingLapseState. The
            // second is allowed to fail on a server that predates the lapse
            // fields without taking the tier down with it.
            // The reading meter is a third, quiet query for the same reason;
            // it mirrors itself into the read hold.
            const [billing, lapseState] = await Promise.all([
                fetchUserBilling(),
                fetchUserBillingLapseState(),
                fetchUserReading(),
                fetchReadingPlans(),
                syncPlanPromo(),
            ]);
            if (mine !== generation) return;
            if (billing) {
                useSubscriptionStore.getState().setServerBilling(billing);
                // The device's memory of its own tier, for the cold start where
                // nothing answers — see lib/subscription/last-known-tier.ts.
                // This is the highest-coverage write site there is: foreground,
                // login, purchase and a 402 all funnel through here. `?? 'none'`
                // mirrors setServerBilling's own null handling — a server that
                // answered with no tier HAS resolved, and recording that is what
                // keeps such a device off the never-resolved branch.
                // Fire-and-forget: a settings write must never delay or fail an
                // entitlement sync.
                void rememberLastKnownTier(billing.subscriptionTier ?? 'none');
                // Only a successful read counts towards the debounce. A failed
                // fetch that started the clock would leave a device that was
                // briefly offline stuck on stale entitlement for a full minute
                // after connectivity returned.
                lastSyncAt = Date.now();
            }
            // Null when the server has no such fields yet, which leaves
            // hasEverSubscribed/showLapseInterstitial at their `null`
            // "unknown" — every consumer already treats that as "do nothing".
            if (lapseState) {
                useSubscriptionStore.getState().setServerBilling(lapseState);
            }

            // This is the one moment `server_tier` is known to be fresh, and
            // `server_tier` only earns its place as a RevenueCat attribute by
            // being comparable against RevenueCat's own view — a stale copy is
            // worse than none, because it manufactures drift that isn't there.
            // Fire-and-forget on purpose: it never rejects (see
            // syncRevenueCatAttributes), and awaiting a second network call
            // here would hold `inFlight` open and delay every caller waiting on
            // the entitlement itself. Cheap when nothing changed — the sync
            // skips an unchanged payload.
            void syncRevenueCatAttributes();
        } finally {
            // Only the newest run owns the marker: a superseded run settling must not clear a forced one.
            if (inFlight === run) inFlight = null;
        }
    })();

    inFlight = run;
    return run;
}

/** Test/logout hook: forget the debounce window. */
export function resetEntitlementSyncState(): void {
    lastSyncAt = null;
    inFlight = null;
    generation++;
}
