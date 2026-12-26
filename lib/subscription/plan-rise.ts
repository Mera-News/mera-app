// A plan that rose mid-session applies at once.
//
// The gateway meters each user against the multiplier their JWT carries, and
// the stored limit only ever rises within a day. So when a billing read shows
// a higher tier than the last one this process saw, the cached JWT (minted for
// the old tier) is dropped and the read hold ends: the next submit carries the
// new tier and is measured against the larger allowance.
//
// This hangs off EVERY successful billing read (`fetchUserBilling`), not only
// entitlement-sync: the Settings plan card and the post-purchase refresh read
// billing directly, and whichever read sees the new tier first is the moment.
// The first read of a process has no tier to compare with, so it drops the JWT
// only when that carries another plan.

import { setReadHold } from '@/lib/subscription/read-hold';

const MULTIPLIER: Readonly<Record<string, number>> = {
  starter: 1,
  individual: 5,
  professional: 20,
};

/**
 * Starter's daily cloud reading in decimal MB. Must match the infra's
 * READ_BUDGET_BASE_BYTES (10,000,000) divided by 1e6; a plan's day is this
 * times its multiplier.
 * ponytail: duplicated constant; expose the limit from the server if it ever
 * changes per user.
 */
export const READING_BASE_MB = 10;

/** 1 for Starter, none and anything unknown. */
export function tierMultiplier(tier: string | null | undefined): number {
  return (tier && MULTIPLIER[tier]) || 1;
}

let lastSeen: number | null = null;
let raisedAt: number | null = null;

/** Called with every successful billing read's tier. Never throws. */
export function noteBillingTier(tier: string | null | undefined): void {
  const now = tierMultiplier(tier);
  const rose = lastSeen !== null && now > lastSeen;
  lastSeen = now;
  try {
    // Lazy: auth-client pulls the whole Better Auth client into any importer.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { invalidateJwtCache, keptJwtTier } = require('@/lib/auth-client') as typeof import('@/lib/auth-client');
    // Also when the kept token carries another plan: a plan that ended, or one that rose between
    // the token and this process's first read. The token is kept for most of an hour.
    const held = keptJwtTier();
    if (rose || (held !== null && tierMultiplier(held) !== now)) invalidateJwtCache();
  } catch {
    // The token is renewed before its hour is over.
  }
  if (!rose) return;
  raisedAt = Date.now();
  void setReadHold({ resetAt: null });
}

/** The second look after a store-side rise: the webhook that tells the server can lag the store. */
export const STORE_RISE_RESYNC_MS = 60_000;
let resyncTimer: ReturnType<typeof setTimeout> | null = null;

function forceEntitlementSync(): void {
  // Lazy: entitlement-sync imports the subscription store, which calls this.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { syncEntitlement } = require('./entitlement-sync') as typeof import('./entitlement-sync');
  void syncEntitlement({ force: true });
}

/**
 * RevenueCat reports a higher plan than it did a moment ago (a purchase, an
 * offer code, a grant). Only a billing read can end the read hold and the
 * server decides the tier, so read it now and once more after
 * `STORE_RISE_RESYNC_MS`. One pending second look at a time.
 */
export function noteStoreTierRise(): void {
  forceEntitlementSync();
  cancelStoreTierResync();
  resyncTimer = setTimeout(() => {
    resyncTimer = null;
    forceEntitlementSync();
  }, STORE_RISE_RESYNC_MS);
}

/** Drops a pending second look (logout or account switch). */
export function cancelStoreTierResync(): void {
  if (resyncTimer) clearTimeout(resyncTimer);
  resyncTimer = null;
}

/** When the plan last rose in this process ("Your new plan applies now."). */
export function getPlanRaisedAt(): number | null {
  return raisedAt;
}

/** Test hook. */
export function resetPlanRiseForTests(): void {
  lastSeen = null;
  raisedAt = null;
  cancelStoreTierResync();
}
