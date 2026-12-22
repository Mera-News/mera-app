// The 30-day trial of Individual, client side. The server owns the rules (once per account, never
// for anyone who has paid, the device check); this file asks, starts, mirrors the answer and
// schedules the one local reminder.
//
// - `fetchTrialOffer` / `useServerTrialOffer`: a quiet `GetTrialOffer` read mirrored into the
//   subscription store and the `trial_offer` settings row. A server without the field fails
//   validation; that is expected and stays out of Sentry.
// - `startTrial`: POST /api/auth/trial/start, bounded to 10 s. No retry daemon, no pending row.
// - `scheduleTrialNotice`: one local notification 3 days before the end, route `trial-ending`.

import { useEffect } from 'react';
import { Platform } from 'react-native';
import { gql } from '@apollo/client';
import i18next from 'i18next';

import client from '@/lib/apollo-client';
import { authClient, invalidateJwtCache } from '@/lib/auth-client';
import logger from '@/lib/logger';
import { useSubscriptionStore, type TrialOfferSnapshot } from '@/lib/stores/subscription-store';
import { TRIAL_ENDS_AT_KEY, TRIAL_OFFER_KEY, TRIAL_USED_KEY } from '@/lib/subscription/use-mera-ai';

export type TrialStartResult = 'started' | 'used' | 'offline' | 'failed';

export const TRIAL_START_TIMEOUT_MS = 10_000;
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

// Newest write wins: a read that left before a later read or a trial start must not overwrite it.
let writeSeq = 0;

/** Mirror an offer (or its absence) into the store and the rows, and keep the reminder in step. */
export async function applyTrialOffer(offer: TrialOfferSnapshot | null, paid: boolean): Promise<void> {
  writeSeq += 1;
  // The server decides per account; a refusal (`used`) sticks over a later read.
  if (offer && useSubscriptionStore.getState().trialUsedAt) offer = { ...offer, eligible: false };
  // A paid plan ends the trial's story: no end date to turn Mera AI off by.
  const endsAt = !paid && offer?.endsAt ? offer.endsAt : null;
  useSubscriptionStore.setState({ trialOffer: offer, trialEndsAt: endsAt, serverPaid: paid });
  await persistRows();
  await scheduleTrialNotice(endsAt);
}

/** Quiet read of the offer. Null on any failure or an old server; changes nothing then. */
export async function fetchTrialOffer(): Promise<TrialOfferSnapshot | null> {
  const mine = ++writeSeq;
  try {
    const { data } = await client.query<{
      userBilling: { entitlementExpiresAt?: string | null; trialOffer?: TrialOfferSnapshot | null } | null;
    }>({
      query: GET_TRIAL_OFFER,
      fetchPolicy: 'no-cache',
      context: { noSyncStatus: true, expectedErrorCodes: ['GRAPHQL_VALIDATION_FAILED'] },
    });
    const billing = data?.userBilling;
    if (!billing) return null;
    const offer = billing.trialOffer
      ? { eligible: billing.trialOffer.eligible, days: billing.trialOffer.days, endsAt: billing.trialOffer.endsAt ?? null }
      : null;
    if (mine !== writeSeq) return offer;
    await applyTrialOffer(offer, billing.entitlementExpiresAt != null);
    return offer;
  } catch {
    return null;
  }
}

/** The mirrored offer; asks the server once when it mounts. Null: not enforced, unknown or old server. */
export function useServerTrialOffer(): TrialOfferSnapshot | null {
  const offer = useSubscriptionStore((s) => s.trialOffer);
  useEffect(() => {
    void fetchTrialOffer();
  }, []);
  return offer;
}

/**
 * One local notification at `endsAt` minus 3 days, or none: a missing, past or too-near end (and a
 * paid plan, which passes null) cancels it. Needs notification permission; a refusal schedules nothing.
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

class TimedOut extends Error {}

/** iOS DeviceCheck token, or null (simulator, Android, module absent). Never throws. */
async function deviceCheckToken(): Promise<string | null> {
  if (Platform.OS !== 'ios') return null;
  try {
    return await require('@/modules/mera-device-attest').deviceCheckToken();
  } catch {
    return null;
  }
}

/**
 * Ask the server to start the trial. `used`: this account or this phone had one. `offline`: the
 * request never got an answer (no network, or past 10 s). `failed`: the server refused or erred.
 * On `started` it refreshes billing, drops the cached JWT, writes the home fact for the saved
 * country and schedules the reminder. Never throws.
 */
export async function startTrial(): Promise<TrialStartResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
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
      timer = setTimeout(() => reject(new TimedOut()), TRIAL_START_TIMEOUT_MS);
    });
    const res = await Promise.race([request, timeout]);
    if (res?.error) return 'failed';
    const data = res?.data ?? (res as unknown as { result?: string; endsAt?: string });
    if (data?.result === 'used') {
      // Remember it so the plan card, the locked screen and blocked entries agree.
      useSubscriptionStore.setState({ trialUsedAt: new Date().toISOString() });
      const s = useSubscriptionStore.getState();
      await applyTrialOffer({ ...(s.trialOffer ?? { days: 30, endsAt: null }), eligible: false }, s.serverPaid ?? false);
      return 'used';
    }
    if (data?.result !== 'started') return 'failed';

    invalidateJwtCache();
    if (data.endsAt) await applyTrialOffer({ eligible: false, days: 30, endsAt: data.endsAt }, false);
    // The billing read supplies the tier ('individual') and the offer's own numbers.
    const { syncEntitlement } = require('@/lib/subscription/entitlement-sync') as typeof import('@/lib/subscription/entitlement-sync');
    await syncEntitlement({ force: true });
    const { saveCountryFact } = require('@/lib/onboarding-data/answers') as typeof import('@/lib/onboarding-data/answers');
    await saveCountryFact().catch((error: unknown) =>
      logger.captureException(error, { tags: { service: 'trial', method: 'saveCountryFact' } }),
    );
    // Rows stored while Free are unscored; sync now. Lazy: the scheduler opens the database.
    void require('@/lib/scheduler/AppScheduler').AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true }).catch(() => undefined);
    return 'started';
  } catch {
    // A transport failure or the 10 s bound; an HTTP error comes back as `error` above.
    return 'offline';
  } finally {
    if (timer) clearTimeout(timer);
  }
}
