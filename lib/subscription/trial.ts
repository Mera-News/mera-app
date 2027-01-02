// The 30-day trial of Individual, client side. The server owns the rules (once per account, never
// for anyone who has paid, the device check); this file asks, starts, mirrors the answer and
// schedules the one local reminder.
//
// - `fetchTrialOffer` / `useServerTrialOffer`: a quiet `GetTrialOffer` read mirrored into the
//   subscription store and the `trial_offer` settings row. A server without the field fails
//   validation; that is expected and stays out of Sentry. On iPhone an offer enters the store only
//   after `phoneCanHaveTrial`: a reader who would be refused never sees one, so no reason is shown.
// - `startTrial`: POST /api/auth/trial/start. One 10 s limit from the tap (phone tokens and request), so the
//   buttons that wait always come back. It answers as soon as the server does; the plan read finishes behind.
//   A request still out at the limit is not dropped: a late "started" still lands. No retry daemon. A Try
//   after the limit sends a new one (the server answers a running trial with `started` again).
// - A lost answer is healed by the offer read: a running trial while the plan says off turns it on.
// - `scheduleTrialNotice`: one local notification 3 days before the end, route `trial-ending`. None
//   while the reader has Mera AI switched off.
// - Only a start the reader asked for clears that switch; a healed one (`turnOn` alone) never does.

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { gql } from '@apollo/client';
import i18next from 'i18next';

import client from '@/lib/apollo-client';
import { authClient, invalidateJwtCache } from '@/lib/auth-client';
import logger from '@/lib/logger';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useSubscriptionStore, type TrialOfferSnapshot } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { ensureCountryFact } from '@/lib/subscription/ensure-country-fact';
import { getPlanAi, hydrateMeraAi, setMeraAiOff, TRIAL_ENDS_AT_KEY, TRIAL_OFFER_KEY, TRIAL_USED_KEY } from '@/lib/subscription/use-mera-ai';

export type TrialStartResult = 'started' | 'used' | 'offline' | 'failed';

export const TRIAL_START_TIMEOUT_MS = 10_000;
/** When the request itself is given up, well past the reader's limit. */
const TRIAL_GIVE_UP_MS = 60_000;
export const TRIAL_CHECK_TIMEOUT_MS = 3_000;
/** Apple's token call has no limit of its own. */
export const DEVICE_TOKEN_TIMEOUT_MS = 5_000;
/** How long a screen waits for the first offer read before it draws without one. */
const OFFER_WAIT_MS = 5_000;
export const TRIAL_NOTICE_LEAD_MS = 3 * 24 * 60 * 60 * 1000;
export const TRIAL_NOTICE_ID = 'trial-ending';

const GET_TRIAL_OFFER = gql`
  query GetTrialOffer {
    userBilling {
      entitlementExpiresAt
      trialOffer {
        eligible
        days
        endsAt
      }
    }
  }
`;

type SettingService = typeof import('@/lib/database/services/setting-service');
const settings = (): SettingService => require('@/lib/database/services/setting-service');

// Row writes run one at a time and each writes what the store holds when its turn comes, so an
// older call can never leave an older value behind a newer one.
let rowQueue: Promise<void> = Promise.resolve();
function persistRows(): Promise<void> {
  rowQueue = rowQueue.then(async () => {
    const { trialOffer, trialEndsAt, trialUsedAt } = useSubscriptionStore.getState();
    try {
      if (trialOffer) await settings().setSetting(TRIAL_OFFER_KEY, JSON.stringify(trialOffer));
      else await settings().deleteSetting(TRIAL_OFFER_KEY);
      if (trialEndsAt) await settings().setSetting(TRIAL_ENDS_AT_KEY, trialEndsAt);
      else await settings().deleteSetting(TRIAL_ENDS_AT_KEY);
      if (trialUsedAt) await settings().setSetting(TRIAL_USED_KEY, trialUsedAt);
    } catch (error) {
      logger.captureException(error, { tags: { service: 'trial', method: 'persistRows' } });
    }
  });
  return rowQueue;
}

// Newest APPLIED write wins: a read that left before an applied read or trial start must not
// overwrite it. A later read that fails applies nothing, so it takes nothing away.
let writeSeq = 0;
let appliedSeq = 0;

/** Mirror an offer (or its absence) into the store and the rows, and keep the reminder in step. */
export async function applyTrialOffer(
  offer: TrialOfferSnapshot | null,
  paid: boolean,
  seq: number = ++writeSeq,
): Promise<void> {
  appliedSeq = seq;
  // The server decides per account; a refusal (`used`) sticks over a later read.
  if (offer && useSubscriptionStore.getState().trialUsedAt) offer = { ...offer, eligible: false };
  // A paid plan ends the trial's story: no end date to turn Mera AI off by.
  const endsAt = !paid && offer?.endsAt ? offer.endsAt : null;
  useSubscriptionStore.setState({ trialOffer: offer, trialEndsAt: endsAt, serverPaid: paid });
  await persistRows();
  // The store's end, not this call's: an account switch during the row write has cleared it.
  await scheduleTrialNotice(useSubscriptionStore.getState().trialEndsAt);
}

async function askPhone(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async (): Promise<boolean> => {
    const token = await deviceCheckToken();
    if (!token) return true;
    const res = (await authClient.$fetch('/trial/check', { method: 'POST', body: { deviceCheckToken: token } })) as {
      data?: { eligible?: boolean } | null;
    };
    return res?.data?.eligible !== false;
  };
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), TRIAL_CHECK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([ask(), late]);
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

// At most one check per account per launch. A pass outlives the launch as the stored eligible
// offer, a refusal as `trialUsedAt`.
let phoneCheck: { userId: string | null; answer: Promise<boolean> } | null = null;

/** False only when the server says this iPhone had a trial. No token, no answer or an old server: true. */
async function phoneCanHaveTrial(): Promise<boolean> {
  if (Platform.OS !== 'ios') return true;
  await hydrateMeraAi();
  const { trialOffer, trialUsedAt } = useSubscriptionStore.getState();
  // Already on screen (never taken back unasked), or already refused.
  if (trialOffer?.eligible || trialUsedAt) return true;
  const { userId } = useUserStore.getState();
  if (phoneCheck?.userId !== userId) phoneCheck = { userId, answer: askPhone() };
  return phoneCheck!.answer;
}

/** `account|end` already turned on by a read. The billing read asks for the offer again, so where it still
 *  says Free (a phone clock behind, at the end of a trial) healing each time would never stop. */
let healed: string | null = null;

let latestRead: Promise<TrialOfferSnapshot | null> = Promise.resolve(null);

/** Quiet read of the offer. Null on any failure or an old server; changes nothing then. */
export function fetchTrialOffer(): Promise<TrialOfferSnapshot | null> {
  latestRead = readTrialOffer();
  return latestRead;
}

async function readTrialOffer(): Promise<TrialOfferSnapshot | null> {
  const mine = ++writeSeq;
  const { userId } = useUserStore.getState();
  // Sign-out changes the user id before it resets the store, so a late answer is seen here.
  const left = () => useUserStore.getState().userId !== userId;
  try {
    const { data } = await client.query<{
      userBilling: { entitlementExpiresAt?: string | null; trialOffer?: TrialOfferSnapshot | null } | null;
    }>({
      query: GET_TRIAL_OFFER,
      fetchPolicy: 'no-cache',
      // Each call sends its own request: a read from before a start must not answer the one after it.
      context: { noSyncStatus: true, expectedErrorCodes: ['GRAPHQL_VALIDATION_FAILED'], queryDeduplication: false },
    });
    const billing = data?.userBilling;
    if (left() || !billing) return null;
    const offer = billing.trialOffer
      ? { eligible: billing.trialOffer.eligible, days: billing.trialOffer.days, endsAt: billing.trialOffer.endsAt ?? null }
      : null;
    const refused = offer?.eligible === true && !(await phoneCanHaveTrial());
    if (left()) return null;
    if (mine < appliedSeq) return offer;
    if (refused) useSubscriptionStore.setState({ trialUsedAt: new Date().toISOString() });
    await applyTrialOffer(offer, billing.entitlementExpiresAt != null, mine);
    // Running at the server while this phone says Free: the answer to the start was lost.
    const ends = useSubscriptionStore.getState().trialEndsAt;
    if (!left() && ends && Date.parse(ends) > Date.now() && healed !== `${userId}|${ends}` && getPlanAi() === 'off') {
      healed = `${userId}|${ends}`;
      turnOn(left);
    }
    return left() ? null : useSubscriptionStore.getState().trialOffer;
  } catch {
    return null;
  }
}

/**
 * The mirrored offer; asks the server once when it mounts. Null: not enforced, no answer or an old
 * server. Undefined: the first read is still out, so a screen can hold its button's place.
 */
export function useServerTrialOffer(): TrialOfferSnapshot | null | undefined {
  const offer = useSubscriptionStore((s) => s.trialOffer);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let mounted = true;
    const done = () => {
      if (mounted) setAsked(true);
    };
    const timer = setTimeout(done, OFFER_WAIT_MS);
    // A newer read elsewhere replaces this one, so wait for whichever is the latest.
    void fetchTrialOffer().then(() => latestRead).then(done);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []);
  return offer ?? (asked ? null : undefined);
}

/** Free days the server gave end on an exact hour; a trial the reader started ends at any instant. */
export const endsOnTheHour = (end: number): boolean => end % 3_600_000 === 0;

/**
 * One local notification at `endsAt` minus 3 days, or none: a missing, past or too-near end (and a
 * paid plan, which passes null, or Mera AI switched off) cancels it. Needs notification permission; a refusal schedules nothing.
 * For free days the reader did not ask for, also the reader's reminder switch: off means nothing is sent.
 */
export async function scheduleTrialNotice(endsAt: string | null, now: number = Date.now()): Promise<void> {
  try {
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(TRIAL_NOTICE_ID);
    const end = endsAt ? Date.parse(endsAt) : NaN;
    if (!Number.isFinite(end)) return;
    const at = end - TRIAL_NOTICE_LEAD_MS;
    if (at <= now) return;
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') return;
    // A cold start can read billing before the stored switch is loaded.
    await hydrateMeraAi();
    if (useSubscriptionStore.getState().aiOff) return;
    if (endsOnTheHour(end)) {
      const { userId, userPersona, fetchUserPersona } = useUserStore.getState();
      if (!userPersona && userId) await fetchUserPersona(userId);
      // Read last, so a switch turned off meanwhile counts.
      if (!useUserStore.getState().userPersona?.notificationsEnabled) return;
    }
    const date = new Intl.DateTimeFormat(i18next.language, { day: 'numeric', month: 'long' }).format(new Date(end));
    await Notifications.scheduleNotificationAsync({
      identifier: TRIAL_NOTICE_ID,
      content: {
        title: i18next.t('trial.endingTitle', { defaultValue: 'Your free trial ends soon' }),
        body: i18next.t('trial.endingBody', { date, defaultValue: 'Mera AI goes back to Free on {{date}}.' }),
        data: { type: 'trial-ending' },
      },
      trigger: { type: 'date' as import('expo-notifications').SchedulableTriggerInputTypes.DATE, date: new Date(at) },
    });
  } catch (error) {
    logger.warn('[trial] notice not scheduled', { error: String(error) });
  }
}

// The switch turned either way, here or read from the account.
useUserStore.subscribe((now, before) => {
  if (now.userPersona?.notificationsEnabled === before.userPersona?.notificationsEnabled) return;
  const { trialEndsAt } = useSubscriptionStore.getState();
  if (trialEndsAt && endsOnTheHour(Date.parse(trialEndsAt))) void scheduleTrialNotice(trialEndsAt);
});

class TimedOut extends Error {}

/** `work`, or `late` once `ms` have passed. */
async function within<T, L>(ms: number, work: Promise<T>, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<L>((resolve) => (timer = setTimeout(() => resolve(late), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** iOS DeviceCheck token, or null (simulator, Android, module absent, no answer in time). Never throws. */
async function deviceCheckToken(): Promise<string | null> {
  if (Platform.OS !== 'ios') return null;
  try {
    const token: Promise<string | null> = require('@/modules/mera-device-attest').deviceCheckToken();
    return await within(DEVICE_TOKEN_TIMEOUT_MS, token, null);
  } catch {
    return null;
  }
}

/** The one rule for showing "Try": the locked For You screen and setup's trial page (both only while
 *  Mera AI is off). */
export const trialOnOffer = (offer: TrialOfferSnapshot | null | undefined): boolean => offer?.eligible === true;

let starting: Promise<TrialStartResult> | null = null;

/** A tap before the limit joins the start that is out. */
export async function startTrial(): Promise<TrialStartResult> {
  if (!useNetworkStore.getState().isConnected) return 'offline';
  const run = (starting ??= requestTrial().finally(() => {
    if (starting === run) starting = null;
  }));
  const result = await within(TRIAL_START_TIMEOUT_MS, run, 'offline' as const);
  if (result === 'offline') {
    if (starting === run) starting = null;
    // The server may have started it: ask.
    void fetchTrialOffer();
  }
  return result;
}

/**
 * Ask the server to start the trial. `used`: this account or this phone had one. `offline`: the
 * request never got an answer. `failed`: the server refused or erred.
 * On `started` it drops the cached JWT, turns the tier on and schedules the reminder; `finishStart`
 * does the rest behind the answer. Never throws.
 */
async function requestTrial(): Promise<TrialStartResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { userId } = useUserStore.getState();
  const left = () => useUserStore.getState().userId !== userId;
  try {
    const token = await deviceCheckToken();
    // The server asks Apple twice, and Apple wants a fresh token for each call.
    const updateToken = token ? await deviceCheckToken() : null;
    const body: Record<string, unknown> = {
      platform: Platform.OS,
      ...(token ? { deviceCheckToken: token } : {}),
      ...(updateToken ? { deviceCheckUpdateToken: updateToken } : {}),
    };
    const request = authClient.$fetch('/trial/start', { method: 'POST', body }) as Promise<{
      data?: { result?: string; endsAt?: string } | null;
      error?: { status?: number } | null;
    }>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimedOut()), TRIAL_GIVE_UP_MS);
    });
    const res = await Promise.race([request, timeout]);
    // The answer belongs to the account that asked; after a switch nothing of it is written.
    if (left() || res?.error) return 'failed';
    const data = res?.data ?? (res as unknown as { result?: string; endsAt?: string });
    if (data?.result === 'used') {
      // Remember it so the plan card, the locked screen and blocked entries agree.
      useSubscriptionStore.setState({ trialUsedAt: new Date().toISOString() });
      const s = useSubscriptionStore.getState();
      await applyTrialOffer({ ...(s.trialOffer ?? { days: 30, endsAt: null }), eligible: false }, s.serverPaid ?? false);
      return 'used';
    }
    if (data?.result !== 'started') return 'failed';

    if (data.endsAt) await applyTrialOffer({ eligible: false, days: 30, endsAt: data.endsAt }, false);
    if (left()) return 'failed';
    turnOn(left);
    // The reader asked for this start, so it also switches Mera AI on.
    await setMeraAiOff(false);
    return 'started';
  } catch {
    // A transport failure or the give-up bound; an HTTP error comes back as `error` above.
    return 'offline';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The server has the trial running: on for the app now, the billing read behind confirms it. */
function turnOn(left: () => boolean): void {
  const already = getPlanAi() === 'on';
  // A billing read sent before the start must not write "none" over it while finishStart saves the home.
  (require('@/lib/subscription/entitlement-sync') as typeof import('@/lib/subscription/entitlement-sync')).supersedeEntitlementSync();
  invalidateJwtCache();
  useSubscriptionStore.setState({ serverTier: 'individual' });
  if (!already) void finishStart(left);
}

/** After "started": the home fact for the saved country, the billing read and a feed sync. */
async function finishStart(left: () => boolean): Promise<void> {
  try {
    // Home first: written after the billing read, it would bring back a home the reader removed meanwhile.
    await ensureCountryFact().catch((error: unknown) =>
      logger.captureException(error, { tags: { service: 'trial', method: 'ensureCountryFact' } }),
    );
    // The billing read supplies the tier and the offer's own numbers.
    const { syncEntitlement } = require('@/lib/subscription/entitlement-sync') as typeof import('@/lib/subscription/entitlement-sync');
    // Its reads retry for minutes on a dead line; a late answer still lands in the store.
    await within(TRIAL_START_TIMEOUT_MS, syncEntitlement({ force: true }), undefined);
    if (left()) return;
    // Rows stored while Free are unscored; sync now. Lazy: the scheduler opens the database.
    await require('@/lib/scheduler/AppScheduler').AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true });
  } catch {
    // Best effort: the next launch's reads catch up.
  }
}
