// Mera AI, two answers. ACCESS (`getMeraAi`, `useMeraAi`) is the one for the For You tab, chat and
// every background wake: may Mera AI run? PLAN (`getPlanAi`, `usePlanAi`) is which plan the reader is
// on. They differ in one case: a Free plan is 'off', but ACCESS is 'on' while processing is On this
// phone AND the model is on it (free there). Cloud chat stays paid, so on this phone the watch holds it
// off until the plan is known to be on.
//
// Over both: the reader's own switch (`setMeraAiOff`). While off, ACCESS is 'off' whatever the plan,
// and PLAN answers as before.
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

import { create } from 'zustand';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import logger from '@/lib/logger';
import { readLastKnownTier } from '@/lib/subscription/last-known-tier';
import { meraAiChoice } from '@/lib/subscription/mera-ai-choice';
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

// Whether On this phone can run, by the rule the fallback to Private cloud uses. Never stored.
const useLocalModel = create(() => ({ runs: false }));

/** Which plan: 'off' is Free, whatever the processing mode. */
export function getPlanAi(): MeraAi {
  return read(Date.now());
}

/** Access as the plan and the phone would have it, before the reader's own switch. */
export function meraAiWithoutChoice(): MeraAi {
  const plan = getPlanAi();
  return plan === 'off' && onThisPhone() && useLocalModel.getState().runs ? 'on' : plan;
}

/** May Mera AI run: for the host, the scheduler and background wakes. */
export function getMeraAi(): MeraAi {
  return useSubscriptionStore.getState().aiOff ? 'off' : meraAiWithoutChoice();
}

/** Reactive: the reader switched Mera AI off. */
export function useMeraAiOff(): boolean {
  return useSubscriptionStore((s) => s.aiOff);
}

/** Reactive `getMeraAi`: re-renders when the plan, the mode or the reader's switch flips it. */
export function useMeraAi(): MeraAi {
  const off = useMeraAiOff();
  const plan = usePlanAi();
  const { useIsOnDeviceProcessing } = protocol();
  const onDevice = useIsOnDeviceProcessing();
  const runs = useLocalModel((s) => s.runs);
  if (off) return 'off';
  return plan === 'off' && onDevice && runs ? 'on' : plan;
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

export const MERA_AI_OFF_KEY = 'mera_ai_off';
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

type ModelManager = typeof import('@/lib/mera-protocol-toolkit/core/modelManager');

/** How long launch waits for the check; a later answer still lands. */
const MODEL_CHECK_WAIT_MS = 2000;

/** A manifest read and the built-in model's availability call, and only while On this phone. */
async function checkLocalModel(): Promise<void> {
  if (!onThisPhone()) return;
  let runs = false;
  try {
    const manager: ModelManager = require('@/lib/mera-protocol-toolkit/core/modelManager');
    runs = await manager.isModelDownloaded();
  } catch {
    // unreadable is not there
  }
  if (runs === useLocalModel.getState().runs) return;
  useLocalModel.setState({ runs });
  notify();
}

async function checkLocalModelCapped(): Promise<void> {
  let wait: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([checkLocalModel(), new Promise<void>((done) => (wait = setTimeout(done, MODEL_CHECK_WAIT_MS)))]);
  clearTimeout(wait);
}

// Cloud chat is paid. The mask is in memory only: the saved choice is never written, and comes back
// with the plan. 'unknown' is masked too, so a Free phone sends nothing before its tier is read.
let chatMasked = false;
const chatStaysOnPhone = (): boolean => onThisPhone() && getPlanAi() !== 'on';

async function syncCloudChat(): Promise<void> {
  const { useMeraProtocolStore: store, SETTING_CHAT_IN_CLOUD } = protocol();
  if (chatStaysOnPhone()) {
    if (store.getState().chatInCloud) {
      chatMasked = true;
      store.setState({ chatInCloud: false });
    }
    return;
  }
  if (!chatMasked) return;
  const saved = await settings().getSetting(SETTING_CHAT_IN_CLOUD).catch(() => null);
  if (!chatMasked || chatStaysOnPhone()) return;
  chatMasked = false;
  store.setState({ chatInCloud: saved === 'true' });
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
    void syncCloudChat();
    notify();
  });
  // Mode and cloud chat only: every notify clears the package's plan-refusal hold, and download
  // progress writes this store many times a second.
  const offMode = protocol().useMeraProtocolStore.subscribe((s, prev) => {
    // A download or a delete moves modelState.
    if (s.processingMode !== prev.processingMode || s.modelState !== prev.modelState) void checkLocalModel();
    if (s.processingMode === prev.processingMode && s.chatInCloud === prev.chatInCloud) return;
    void syncCloudChat();
    notify();
  });
  const { AppState } = require('react-native') as typeof import('react-native');
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    bump();
    void checkLocalModel();
  });
  unwatch = () => {
    off();
    offMode();
    sub.remove();
  };
  armTrialTimer();
  void syncCloudChat();
  void checkLocalModel();
}

/**
 * Load the rows a cold start reads: the processing mode, the last resolved tier, the trial's end, the
 * mirrored offer and the reader's switch.
 * Memoised per process. A wake never runs `hydrateAllStores`, so each background entry calls this.
 * Never rejects: after a failed read the next call reads again, and no model is asked until one works.
 */
export function hydrateMeraAi(): Promise<void> {
  if (hydrating) return hydrating;
  let run: Promise<void> | null = null;
  run = (async () => {
    // Before the reads, so a stored cloud chat is masked the moment any store hydration loads it.
    startMeraAiWatch();
    try {
      // A wake hydrates nothing else, and the access answer needs the mode. Never rejects.
      await protocol().useMeraProtocolStore.getState().hydrateFromDb();
      const [tier, ends, offerRaw, usedRaw, offRaw] = await Promise.all([
        readLastKnownTier(),
        settings().getSetting(TRIAL_ENDS_AT_KEY),
        settings().getSetting(TRIAL_OFFER_KEY),
        settings().getSetting(TRIAL_USED_KEY),
        settings().getSetting(MERA_AI_OFF_KEY),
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
      const fromRows = (s: ReturnType<typeof useSubscriptionStore.getState>) => {
        const offer = s.trialOffer ?? trialOffer;
        return {
          lastKnownTier: s.lastKnownTier ?? tier,
          trialEndsAt: s.trialEndsAt ?? ends,
          trialOffer: offer && usedAt ? { ...offer, eligible: false } : offer,
          trialUsedAt: s.trialUsedAt ?? usedAt,
          aiOff: s.aiOff || offRaw === '1',
        };
      };
      // Only a Free plan's answer depends on the model. Ask before the plan is published, or access
      // would go off and back on at every launch (each flip restarts the quiet-topic clock).
      const now = useSubscriptionStore.getState();
      const next = { ...now, ...fromRows(now) };
      const plan = deriveMeraAi({ ...next, paid: next.serverPaid, storeTier: next.tier, now: Date.now() });
      if (plan === 'off') await checkLocalModelCapped();
      // A sign-out came between: these rows are the last reader's.
      if (hydrating !== run) return;
      useSubscriptionStore.setState(fromRows);
      meraAiChoice.read = true;
    } catch {
      // Best effort: the answer stays 'unknown', which shows no lock.
      if (hydrating === run) hydrating = null;
      return;
    }
    await syncCloudChat();
    notify();
  })();
  hydrating = run;
  return run;
}

/** After rows were written past `setMeraAiOff` (a restored backup): the store takes the stored switch. */
export async function reloadMeraAiOff(): Promise<void> {
  await hydrateMeraAi();
  try {
    const aiOff = (await settings().getSetting(MERA_AI_OFF_KEY)) === '1';
    if (useSubscriptionStore.getState().aiOff === aiOff) return;
    useSubscriptionStore.setState({ aiOff });
  } catch (error) {
    logger.captureException(error, { tags: { service: 'mera-ai', method: 'reloadMeraAiOff' } });
    return;
  }
  const { scheduleTrialNotice } = require('@/lib/subscription/trial') as typeof import('@/lib/subscription/trial');
  await scheduleTrialNotice(useSubscriptionStore.getState().trialEndsAt);
}

/**
 * The reader's own switch, kept on this phone. Only their actions call this with `false`, never a
 * plan or free days that arrive by themselves.
 */
export async function setMeraAiOff(off: boolean): Promise<void> {
  // The stored row is loaded first, or it would land afterwards and undo this.
  await hydrateMeraAi();
  if (useSubscriptionStore.getState().aiOff === off) return;
  useSubscriptionStore.setState({ aiOff: off });
  try {
    if (off) await settings().setSetting(MERA_AI_OFF_KEY, '1');
    else await settings().deleteSetting(MERA_AI_OFF_KEY);
  } catch (error) {
    logger.captureException(error, { tags: { service: 'mera-ai', method: 'setMeraAiOff' } });
  }
  // Only cancels the reminder while off.
  const { scheduleTrialNotice } = require('@/lib/subscription/trial') as typeof import('@/lib/subscription/trial');
  await scheduleTrialNotice(useSubscriptionStore.getState().trialEndsAt);
  if (off) return;
  // Not awaited: a whole sync must not hold the switch.
  const { AppScheduler } = require('@/lib/scheduler/AppScheduler') as typeof import('@/lib/scheduler/AppScheduler');
  void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true }).catch((error: unknown) =>
    logger.captureException(error, { tags: { service: 'mera-ai', method: 'setMeraAiOff' } }),
  );
}

/** Logout and account switch: the memory goes with the stores; the rows went with the database, so the
 *  next reader has no switch to read. */
export function resetMeraAi(): void {
  hydrating = null;
  meraAiChoice.read = true;
  unwatch?.();
  unwatch = null;
  chatMasked = false;
  useLocalModel.setState({ runs: false });
  if (timer) clearTimeout(timer);
  timer = null;
}
