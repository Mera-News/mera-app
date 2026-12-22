// Mera AI, two answers. ACCESS (`getMeraAi`, `useMeraAi`) is the one for the For You tab, chat and
// every background wake: may Mera AI run? PLAN (`getPlanAi`, `usePlanAi`) is which plan the reader is
// on. They differ in one case: a Free plan is 'off', but ACCESS is 'on' while processing is On this
// phone (free there). Cloud chat stays paid, so the watch switches it off for a Free plan.
//
// PLAN: `'on'` is an effective tier of individual or professional (a paid plan, the 30-day trial, a live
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

import { ProcessingMode } from '@/lib/generated/graphql-types';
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

// Required at call time, like the settings service below: the store opens the database on import.
type ProtocolStore = typeof import('@/lib/stores/mera-protocol-store');
const protocol = (): ProtocolStore => require('@/lib/stores/mera-protocol-store');

const onThisPhone = (): boolean => protocol().useMeraProtocolStore.getState().processingMode === ProcessingMode.OnDevice;

/** Which plan: 'off' is Free, whatever the processing mode. */
export function getPlanAi(): MeraAi {
  return read(Date.now());
}

/** May Mera AI run: for the host, the scheduler and background wakes. */
export function getMeraAi(): MeraAi {
  const plan = getPlanAi();
  return plan === 'off' && onThisPhone() ? 'on' : plan;
}

/** Reactive `getMeraAi`: re-renders when the plan or the mode flips it. */
export function useMeraAi(): MeraAi {
  const plan = usePlanAi();
  const { useIsOnDeviceProcessing } = protocol();
  const onDevice = useIsOnDeviceProcessing();
  return plan === 'off' && onDevice ? 'on' : plan;
}

/** Reactive `getPlanAi`: the verdict only, so a component re-renders when it flips. */
export function usePlanAi(): MeraAi {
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

/** Cloud chat is paid. Only a known Free plan switches it off; 'unknown' never does. */
function keepChatOnPhone(): void {
  const p = protocol().useMeraProtocolStore.getState();
  if (p.chatInCloud && p.processingMode === ProcessingMode.OnDevice && getPlanAi() === 'off') p.setChatInCloud(false);
}

/** One watch per process: notify on every plan or mode change, arm the trial-end timer, re-read on foreground. */
export function startMeraAiWatch(): void {
  if (unwatch) return;
  let lastEnds = useSubscriptionStore.getState().trialEndsAt;
  const off = useSubscriptionStore.subscribe((s) => {
    if (s.trialEndsAt !== lastEnds) {
      lastEnds = s.trialEndsAt;
      armTrialTimer();
    }
    keepChatOnPhone();
    notify();
  });
  // Mode and cloud chat only: every notify clears the package's plan-refusal hold, and download
  // progress writes this store many times a second.
  const offMode = protocol().useMeraProtocolStore.subscribe((s, prev) => {
    if (s.processingMode === prev.processingMode && s.chatInCloud === prev.chatInCloud) return;
    keepChatOnPhone();
    notify();
  });
  const { AppState } = require('react-native') as typeof import('react-native');
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') bump();
  });
  unwatch = () => {
    off();
    offMode();
    sub.remove();
  };
  armTrialTimer();
  keepChatOnPhone();
}

/**
 * Load the rows a cold start reads: the processing mode, the last resolved tier, the trial's end and
 * the mirrored offer.
 * Memoised per process. A wake never runs `hydrateAllStores`, so each background entry calls this.
 * Never rejects: an unreadable row is no row.
 */
export function hydrateMeraAi(): Promise<void> {
  hydrating ??= (async () => {
    try {
      // A wake hydrates nothing else, and the access answer needs the mode. Never rejects.
      await protocol().useMeraProtocolStore.getState().hydrateFromDb();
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
