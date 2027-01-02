import { create } from 'zustand';
import logger from '@/lib/logger';
import type { CustomerInfo } from 'react-native-purchases';
import { getActiveTier, isAnonymousCustomerInfo, type SubscriptionTier } from '@/lib/revenuecat';
import { deriveAiAccess, type AiAccess } from '@/lib/subscription/ai-access';
import { clearJwtSubscriptionLock } from '@/lib/subscription/jwt-subscription-gate';
import { cancelStoreTierResync, noteStoreTierRise, tierMultiplier } from '@/lib/subscription/plan-rise';

/** The subset of `userBilling` this store mirrors. */
export interface ServerBillingSnapshot {
  subscriptionTier?: string | null;
  hasEverSubscribed?: boolean | null;
  showLapseInterstitial?: boolean | null;
  grantExpiresAt?: string | null;
  /** Set while a store plan is paid for; a trial or a grant carries none. */
  entitlementExpiresAt?: string | null;
}

/** The server's trial offer, mirrored (GetTrialOffer). Null `endsAt` until a trial has started. */
export interface TrialOfferSnapshot {
  eligible: boolean;
  days: number;
  endsAt: string | null;
}

interface SubscriptionState {
  /** Highest active entitlement per RevenueCat, or null when none. */
  tier: SubscriptionTier;
  /** Convenience flag: true when any paid tier is active per RevenueCat. */
  isPremium: boolean;
  /** Latest CustomerInfo from RevenueCat (null until first sync). */
  customerInfo: CustomerInfo | null;

  /**
   * `subscriptionTier` as last read from OUR server — the source of truth.
   * `null` means "never heard from the server", NOT "no subscription"; the
   * difference is what keeps `aiAccess` at `'unknown'` instead of flashing a
   * lock at a paying user on cold start.
   */
  serverTier: string | null;
  /** Server-derived: has this user ever held a paid tier. `null` until known. */
  hasEverSubscribed: boolean | null;
  /** Server-derived: is an unacknowledged lapse interstitial owed. `null` until known. */
  showLapseInterstitial: boolean | null;
  /**
   * ISO instant a free Starter grant ends, or `null`. Only a server that does not
   * enforce the trial grants one.
   *
   * DISPLAY ONLY, and this is a hard rule rather than a style preference: the
   * grant is computed and enforced entirely server-side from the account's
   * creation date, and the app is only ever REFLECTING that answer. Nothing
   * may branch on this value to decide access — `serverTier` (already elevated
   * by the server) is the only entitlement signal, and a device clock must
   * never enter the decision. Safe uses: a countdown,
   * hiding a RevenueCat Customer Center button that would open onto nothing.
   */
  grantExpiresAt: string | null;
  /** True while a store plan is paid for, from `entitlementExpiresAt`. `null` until known. */
  serverPaid: boolean | null;
  /** The server's trial offer, or null (not enforced, old server, not read yet). */
  trialOffer: TrialOfferSnapshot | null;
  /** ISO instant the server refused a trial here (this account or this phone had one); forces `eligible` false. */
  trialUsedAt: string | null;
  /**
   * ISO instant the running trial ends. Cleared once a paid plan is seen. Read by `getMeraAi` so a
   * stale 'individual' answer turns off when the trial is over, before the next billing read.
   */
  trialEndsAt: string | null;
  /** The tier row from the last resolved read (`last_known_subscription_tier`), for a cold start. */
  lastKnownTier: string | null;
  /** The reader switched Mera AI off on this phone. Wins over every plan and free days. */
  aiOff: boolean;
  /** Bumped by the trial-end timer and each foreground so selectors re-read the clock. */
  meraAiTick: number;

  /** Replace the CustomerInfo and derive tier/isPremium from it. */
  setCustomerInfo: (info: CustomerInfo | null) => void;
  /** Push a `userBilling` snapshot from the server. Wins over RevenueCat. */
  setServerBilling: (billing: ServerBillingSnapshot | null) => void;
  /**
   * Record that the server refused a guarded AI query with a 402.
   *
   * Deliberately writes `serverTier: 'none'` rather than adding a separate
   * "locked" latch: a 402 *is* the server saying the tier is `none`, so this
   * keeps one field for one fact. A later `setServerBilling` — including the
   * forced one `recordAiLocked` kicks off — simply overwrites it, so a
   * mid-flight re-subscribe self-heals with no extra clearing logic.
   */
  markServerLocked: () => void;
  /** Clear the lapse flag locally once the ack mutation has been sent. */
  clearLapseInterstitial: () => void;
  /** Clear on logout / user switch. */
  reset: () => void;
}

const initialState = {
  tier: null as SubscriptionTier,
  isPremium: false,
  customerInfo: null as CustomerInfo | null,
  serverTier: null as string | null,
  hasEverSubscribed: null as boolean | null,
  showLapseInterstitial: null as boolean | null,
  grantExpiresAt: null as string | null,
  serverPaid: null as boolean | null,
  trialOffer: null as TrialOfferSnapshot | null,
  trialUsedAt: null as string | null,
  trialEndsAt: null as string | null,
  lastKnownTier: null as string | null,
  aiOff: false,
  meraAiTick: 0,
};

export const useSubscriptionStore = create<SubscriptionState>()((set, get) => ({
  ...initialState,

  setCustomerInfo: (info) => {
    // Reject a CustomerInfo that has forgotten the user's purchase history.
    //
    // When RevenueCat's own backend is unreachable — a 522 from POST /v1/receipts
    // when RevenueCat cannot reach Apple, observed on a real device — the SDK
    // synthesises an offline CustomerInfo and pushes it through the update
    // listener ("Computed offline CustomerInfo from 0 products with 0 active
    // entitlements"). It carries no marker: there is no "was this computed
    // offline" flag on the type. So key off the invariant instead. Purchase
    // history is append-only, and a payload claiming the user has bought
    // NOTHING when we already saw purchases has not observed a state
    // transition — it has lost its data. Keep what we had; the SDK re-posts the
    // receipt and the real answer arrives moments later.
    //
    // Narrow on purpose: a genuine expiry keeps allPurchasedProductIdentifiers
    // populated and flips entitlements.active, so it still downgrades normally.
    // `null` (the getCustomerInfoSafe failure path) still clears to 'unknown'.
    // And `reset()` runs on logout/user-switch before any new info arrives, so
    // there is no stale `prev` for user B to inherit.
    const prev = get().customerInfo;
    // `?? 0` rather than a bare `.length`: an older bridge payload missing the
    // field must fall through to the normal path, never crash the listener.
    const nextHistory = info?.allPurchasedProductIdentifiers?.length ?? 0;
    const prevHistory = prev?.allPurchasedProductIdentifiers?.length ?? 0;
    if (info && prev && nextHistory === 0 && prevHistory > 0) {
      return;
    }
    const tier = getActiveTier(info);
    // A rise seen by an already-identified customer (not the cold start, not
    // the anonymous-to-identified step loginRevenueCat syncs itself) is the
    // only news a store-side purchase, offer code or grant sends while the app
    // stays open. No plan (a free reader) ranks below Starter.
    const rank = (t: SubscriptionTier) => (t ? tierMultiplier(t) : 0);
    const rose = prev !== null && !isAnonymousCustomerInfo(prev) && rank(tier) > rank(get().tier);
    set({ customerInfo: info, tier, isPremium: tier !== null });
    if (rose) noteStoreTierRise();
  },

  setServerBilling: (billing) => {
    if (!billing) return;
    // The ONE signal that lifts the /token 403 latch, and it is deliberately
    // this one: every path that can end a refusal — a purchase
    // (refreshUserBillingAfterPurchase) and the periodic/foreground
    // syncEntitlement — lands here.
    //
    // Requires an EXPLICIT paid tier, using the same `undefined`-ignoring rule
    // as the setter below: the lapse-state query does not select
    // subscriptionTier, and `'none'` is the refusal, not a lift. This mirrors
    // the server's own `hasActiveSubscription` check, so the next getJwtToken()
    // is only re-armed when the gate it faces will actually pass.
    if (
      billing.subscriptionTier !== undefined &&
      billing.subscriptionTier !== null &&
      billing.subscriptionTier !== 'none'
    ) {
      clearJwtSubscriptionLock();
    }
    set({
      // `undefined` (a query that didn't select the field) must not erase a
      // value we already know; only an explicit value overwrites.
      ...(billing.subscriptionTier !== undefined
        ? { serverTier: billing.subscriptionTier ?? 'none' }
        : {}),
      ...(billing.hasEverSubscribed != null
        ? { hasEverSubscribed: billing.hasEverSubscribed }
        : {}),
      ...(billing.showLapseInterstitial != null
        ? { showLapseInterstitial: billing.showLapseInterstitial }
        : {}),
      // `!== undefined`, not `!= null`, unlike the two above: an explicit
      // `null` is the meaningful answer "no grant is providing your access"
      // (window closed, or a paying subscriber), and it MUST clear a stale
      // countdown. Only an unselected field — `undefined` — is ignored.
      ...(billing.grantExpiresAt !== undefined
        ? { grantExpiresAt: billing.grantExpiresAt }
        : {}),
      ...(billing.entitlementExpiresAt !== undefined
        ? { serverPaid: billing.entitlementExpiresAt != null }
        : {}),
    });
  },

  markServerLocked: () => set({ serverTier: 'none' }),

  clearLapseInterstitial: () => set({ showLapseInterstitial: false }),

  // Every server-sourced field resets too. Leaving `serverTier` behind would
  // hand user B user A's entitlement for the rest of the session, and resetting
  // it to `'none'` rather than `null` would flash Mera News Free across a
  // logout → login round trip. `null` = "unknown", which is the truth here.
  reset: () => {
    // Otherwise user B inherits user A's /token refusal for the whole session
    // and never gets a JWT, whatever they are subscribed to.
    clearJwtSubscriptionLock();
    // A pending second look must not sync for the next account.
    cancelStoreTierResync();
    set({ ...initialState });
  },
}));

/** Reactive selector: is the user on any paid tier (RevenueCat's view). */
export const useIsPremium = () => useSubscriptionStore((s) => s.isPremium);

/** Reactive selector: the active subscription tier (or null). */
export const useSubscriptionTier = () => useSubscriptionStore((s) => s.tier);

function selectAiAccess(s: SubscriptionState): AiAccess {
  return deriveAiAccess({
    serverTier: s.serverTier,
    // Not merely "is it non-null". The SDK configures ANONYMOUSLY at app start
    // (no appUserID is passed) and its empty CustomerInfo reaches this store
    // seconds before `loginRevenueCat` identifies the user — so a plain
    // null-check answers "yes, RevenueCat has spoken" for a payload about
    // nobody, and a paying subscriber sees Mera News Free flash on every cold
    // start. See `isAnonymousCustomerInfo`.
    hasCustomerInfo: s.customerInfo !== null && !isAnonymousCustomerInfo(s.customerInfo),
    isPremium: s.isPremium,
  });
}

/**
 * Reactive: is Mera's AI layer available. Returns a primitive, so components
 * re-render only when the verdict itself changes.
 */
export const useAiAccess = (): AiAccess => useSubscriptionStore(selectAiAccess);

/**
 * Imperative twin of `useAiAccess`, for the callers that are not components —
 * scheduler task conditions, the chat store's own actions, the 402 recorder.
 */
export function getAiAccess(): AiAccess {
  return selectAiAccess(useSubscriptionStore.getState());
}
