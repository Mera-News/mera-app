// Mera AI access: one answer for the For You tab, chat and every background wake.
//
// `'on'` is an effective tier of individual or professional (a paid plan, the 30-day trial, a live
// launch grant), and starter while the server still answers it (enforcement off). `'off'` is Free.
// `'unknown'` is "nothing has answered yet": the lock never renders for it, and AI work is allowed
// (the gateway refuses a Free account by itself, and the package maps that refusal).
//
// Before the stores hydrate (cold start, background wakes) the inputs are the
// `last_known_subscription_tier` row and the stored `trial_ends_at`, so a Free phone runs no persona
// query and a trial that ended while the app was closed answers off. RevenueCat can grant, never deny.
//
// The package reads `meraAiAllowed` at call time and needs `notifyMeraAiAccessChange()` on every
// flip, so the watch below calls it on each store change and by timer at the trial's end.

import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { readLastKnownTier } from '@/lib/subscription/last-known-tier';
import { DEV_FORCE_AI_ACCESS } from '@/lib/config/feature-gates';

export type MeraAi = 'unknown' | 'on' | 'off';

export interface MeraAiInputs {
  serverTier: string | null;
  lastKnownTier: string | null;
  trialEndsAt: string | null;
  paid: boolean | null;
  /** RevenueCat's own tier, which may grant. */
  storeTier: string | null;
  now: number;
}

const ON_TIERS = new Set(['starter', 'individual', 'professional']);

export function deriveMeraAi(i: MeraAiInputs): MeraAi {
  if (__DEV__ && DEV_FORCE_AI_ACCESS !== null) return DEV_FORCE_AI_ACCESS === 'locked' ? 'off' : 'on';
  if (i.storeTier === 'individual' || i.storeTier === 'professional') return 'on';
  const tier = i.serverTier ?? i.lastKnownTier;
  if (tier === null) return 'unknown';
  if (!ON_TIERS.has(tier)) return 'off';
  // A trial answers 'individual' until the server's next read says otherwise.
  const ends = i.trialEndsAt ? Date.parse(i.trialEndsAt) : NaN;
  if (Number.isFinite(ends) && i.paid !== true && i.now >= ends) return 'off';
  return 'on';
}

function read(now: number): MeraAi {
  const s = useSubscriptionStore.getState();
  return deriveMeraAi({
    serverTier: s.serverTier,
    lastKnownTier: s.lastKnownTier,
    trialEndsAt: s.trialEndsAt,
    paid: s.serverPaid,
    storeTier: s.tier,
    now,
  });
}

/** Imperative twin of `useMeraAi`, for the host, the scheduler and background wakes. */
export function getMeraAi(): MeraAi {
  return read(Date.now());
}

/** Reactive: the verdict only, so a component re-renders when it flips. */
export function useMeraAi(): MeraAi {
  return useSubscriptionStore((s) =>
    deriveMeraAi({
      serverTier: s.serverTier,
      lastKnownTier: s.lastKnownTier,
      trialEndsAt: s.trialEndsAt,
      paid: s.serverPaid,
      storeTier: s.tier,
      now: Date.now() + 0 * s.meraAiTick,
    }),
  );
}

export const TRIAL_ENDS_AT_KEY = 'trial_ends_at';
export const TRIAL_OFFER_KEY = 'trial_offer';
/** When the server refused a trial here (ISO), no device id. */
export const TRIAL_USED_KEY = 'trial_used_here';
/** A refusal older than this is forgotten on the next start, so the app asks the server again. */
const TRIAL_USED_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

type SettingService = typeof import('@/lib/database/services/setting-service');
const settings = (): SettingService => require('@/lib/database/services/setting-service');

let hydrating: Promise<void> | null = null;
let unwatch: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function bump(): void {
  useSubscriptionStore.setState((s) => ({ meraAiTick: s.meraAiTick + 1 }));
}

/** Tell the package the answer may have changed; it acts on a real flip only. */
function notify(): void {
  try {
    require('@/lib/subscription/ai-access-gate').notifyMeraAiAccessChange();
  } catch {
    // No host registered yet (a test, a wake before registration): nothing to tell.
  }
}

const MAX_TIMER_MS = 2 ** 31 - 1;

function armTrialTimer(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const ends = useSubscriptionStore.getState().trialEndsAt;
  const at = ends ? Date.parse(ends) : NaN;
  if (!Number.isFinite(at) || at <= Date.now()) return;
  timer = setTimeout(() => {
    timer = null;
    bump();
    // The server's own answer follows: the trial is over there too.
    void require('@/lib/subscription/entitlement-sync').syncEntitlement({ force: true });
  }, Math.min(at - Date.now(), MAX_TIMER_MS));
}

/** One watch per process: notify on every store change, arm the trial-end timer, re-read on foreground. */
export function startMeraAiWatch(): void {
  if (unwatch) return;
  let lastEnds = useSubscriptionStore.getState().trialEndsAt;
  const off = useSubscriptionStore.subscribe((s) => {
    if (s.trialEndsAt !== lastEnds) {
      lastEnds = s.trialEndsAt;
      armTrialTimer();
    }
    notify();
  });
  const { AppState } = require('react-native') as typeof import('react-native');
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') bump();
  });
  unwatch = () => {
    off();
    sub.remove();
  };
  armTrialTimer();
}

/**
 * Load the rows a cold start reads: the last resolved tier, the trial's end and the mirrored offer.
 * Memoised per process. A wake never runs `hydrateAllStores`, so each background entry calls this.
 * Never rejects: an unreadable row is no row.
 */
export function hydrateMeraAi(): Promise<void> {
  hydrating ??= (async () => {
    try {
      const [tier, ends, offerRaw, usedRaw] = await Promise.all([
        readLastKnownTier(),
        settings().getSetting(TRIAL_ENDS_AT_KEY),
        settings().getSetting(TRIAL_OFFER_KEY),
        settings().getSetting(TRIAL_USED_KEY),
      ]);
      let trialOffer = null;
      try {
        const o = offerRaw ? JSON.parse(offerRaw) : null;
        if (o && typeof o.eligible === 'boolean' && typeof o.days === 'number') trialOffer = o;
      } catch {
        // a corrupt row is no row
      }
      // Older builds wrote '1' with no date; it never counts as recent.
      const usedAt = usedRaw && Date.now() - Date.parse(usedRaw) < TRIAL_USED_KEEP_MS ? usedRaw : null;
      // A read that already landed wins over the stored rows, except over a refusal.
      useSubscriptionStore.setState((s) => {
        const offer = s.trialOffer ?? trialOffer;
        return {
          lastKnownTier: s.lastKnownTier ?? tier,
          trialEndsAt: s.trialEndsAt ?? ends,
          trialOffer: offer && usedAt ? { ...offer, eligible: false } : offer,
          trialUsedAt: s.trialUsedAt ?? usedAt,
        };
      });
    } catch {
      // Best effort: the answer stays 'unknown', which allows work and shows no lock.
    }
    startMeraAiWatch();
    notify();
  })();
  return hydrating;
}

/** Logout and account switch: the memory goes with the stores; the rows went with the database. */
export function resetMeraAi(): void {
  hydrating = null;
  unwatch?.();
  unwatch = null;
  if (timer) clearTimeout(timer);
  timer = null;
}
