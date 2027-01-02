// When the setup tour is offered again after the free days restart, and the phone's own record of
// that offer. A trial end on an exact hour is the restarted one; an ordinary trial ends at any instant.
import * as Notifications from 'expo-notifications';

import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { WHATS_NEW_RELEASED_AT } from '@/lib/ota-notice';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { endsOnTheHour, fetchTrialOffer } from '@/lib/subscription/trial';

// Must equal the server's grant instant; set at release (scripts/check-fresh-start.js). Far ahead until
// then, so nothing opens by itself.
export const FRESH_START_AT = '2099-01-01T10:00:00.000Z';

const KEY = 'fresh_start';
const DAY = 24 * 60 * 60 * 1000;

// The account whose tap is not answered yet. Memory outlives a sign-out, so it never counts for another one.
let askedBy: string | null = null;

/** True from this account's tapped reminder until the offer is answered (`seen`) or setup is finished (`done`). */
export const freshStartAsked = (userId: string): boolean => askedBy === userId;

// Any row stops the offer from opening by itself; `asked` opens it, also after an earlier `seen` or `done`.
/** `userId`: the account that tapped; null writes only the row, so the offer waits for the next launch. */
export async function askFreshStart(userId: string | null): Promise<void> {
  askedBy = userId;
  await setSetting(KEY, 'asked');
}

export async function markFreshStartSeen(): Promise<void> {
  askedBy = null;
  await setSetting(KEY, 'seen');
}

export async function markFreshStartDone(): Promise<void> {
  askedBy = null;
  await setSetting(KEY, 'done');
}

/** Only reads the permission. Quiet delivery on iOS (provisional) counts, and expo calls it undetermined. */
async function mayNotify(): Promise<boolean> {
  const { status, ios } = await Notifications.getPermissionsAsync();
  // eslint-disable-next-line import/namespace -- the resolver cannot follow expo's export-star
  return status === 'granted' || ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

/**
 * The offer to show now, null for none, or 'unread' when a server answer is missing and a later ask may
 * get it (offline, or a cold start's first seconds). A tapped reminder always has an offer: the reader said
 * yes to it. `auto`: it may open by itself, without one.
 * `until`: the restarted trial's end. `off`: the reader switched Mera AI off.
 */
export async function freshStartDue(
  user: { id: string; createdAt: Date | string },
  auto: boolean,
): Promise<{ until: string | null; off: boolean } | 'unread' | null> {
  const row = await getSetting(KEY);
  const byItself = !freshStartAsked(user.id) && row !== 'asked';
  const age = Date.now() - Date.parse(FRESH_START_AT);
  if (byItself) {
    if (!auto || row !== null || age < 0 || age >= 30 * DAY) return null;
    if (!(new Date(user.createdAt).getTime() <= WHATS_NEW_RELEASED_AT)) return null;
  }

  const offer = await fetchTrialOffer();
  const { serverPaid, trialEndsAt, aiOff } = useSubscriptionStore.getState();
  // Never an offer that leaves the free days out.
  if (!offer && serverPaid !== true) return 'unread';

  const ends = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
  const restarted = ends > Date.now() && endsOnTheHour(ends);
  if (byItself) {
    if (restarted && ends - Date.now() < 14 * DAY) return null;
    // A reader with a reminder hour gets a week to be asked by it, where this phone may show it.
    if (age < 7 * DAY && (await mayNotify())) {
      const persona = await useUserStore.getState().fetchUserPersona(user.id);
      if (!persona) return 'unread';
      if (persona.notificationsEnabled && persona.preferredNotificationWindow?.length) return null;
    }
  }
  return { until: restarted ? trialEndsAt : null, off: aiOff };
}
