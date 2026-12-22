// Install-boundary reset (S10).
//
// The iOS keychain is an artifact that SURVIVES app uninstall. That means the
// better-auth cookie also survives, and after a reinstall the app silently
// resumed the old session, skipping the welcome view entirely (and resuming
// into onboarding with a POP_TO_TOP warning).
//
// The app's OWN storage (the WatermelonDB settings table) dies with the
// uninstall, so a marker there detects the boundary: marker absent AND no
// local identity → this is a fresh-looking install, and any surviving
// keychain credentials are leftovers from a previous install.
//
// What happens at the boundary: the session cookie keys and the ACCOUNT
// credentials (attest keyId, device UUID) are cleared. Consequence: a reinstall
// lands signed out on the welcome view and signs back in. On iOS the surviving
// session token is set aside first, so that sign-in can keep the same account
// (lib/device-auth.ts). This is an install-boundary reset, not a silent
// logout — the never-silent-logout invariant guards MID-SESSION state, and
// after a reinstall the local identity is already gone (cached_user_id died
// with the app); the surviving cookie is the anomaly being corrected.
//
// UPDATE SAFETY: an app UPDATE keeps the settings table, so even installs
// predating the marker have `cached_user_id` and are left untouched — only
// a genuinely empty database triggers the reset. Fail-safe: any read error
// clears nothing and leaves the marker unwritten (retried next launch).

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import logger from '@/lib/logger';
import { releaseAuthReadQuarantine } from '@/lib/security/install-boundary-latch';
import { CHUNK_MARKER, secureStore } from '@/lib/utils/secure-store-adapter';

const APP_SLUG = Constants.expoConfig?.slug || 'app';

/** Settings-table marker whose ABSENCE (alongside an absent identity) marks a
 *  fresh install. Never in SecureStore — it must die with the uninstall. */
export const HAS_LAUNCHED_SETTING_KEY = 'has_launched';

/** The surviving session token of a previous install, as JSON `{cookie}`.
 *  lib/device-auth.ts reads it to bind the new App Attest key, and adds its
 *  failure count. */
export const PREVIOUS_SESSION_STORE_KEY = `${APP_SLUG}_previous_session`;

// Cleared at the boundary.
const BOUNDARY_CLEARED_KEYS = [
  `${APP_SLUG}_cookie`,
  `${APP_SLUG}_session_data`,
  `${APP_SLUG}_appattest_key_id`,
  `${APP_SLUG}_appattest_key_proven`,
  `${APP_SLUG}_device_attest_device_id`,
];

// The RETIRED device reference (lib/device-auth.ts no longer sends, reads or
// stores it). Deleted on EVERY launch, ahead of the has-launched early
// return, so installs that already carry the marker lose it too. Idempotent,
// so no marker of its own; inlined rather than imported so this launch-path
// module does not pull lib/device-auth (and auth-client) into its graph.
const RETIRED_DEVICE_REF_KEY = `${APP_SLUG}_device_ref`;

let enforcing: Promise<void> | null = null;
let resetThisProcess = false;

/** Whether THIS process performed the boundary reset. The launch gate must
 *  then ignore the session atom (it may hold a session fetched with the
 *  now-deleted cookie) and suppress login's session shortcut. */
export function wasInstallBoundaryReset(): boolean {
  return resetThisProcess;
}

/** Copy the session token aside before the cookie is cleared. No token leaves
 *  an earlier copy alone. Expiry is the server's call, not the phone clock's.
 *  Never throws: a failure means the plain clear. */
async function keepPreviousSession(): Promise<void> {
  try {
    const key = `${APP_SLUG}_cookie`;
    let raw = await secureStore.getItemAsync(key);
    // @better-auth/expo splits a large jar over `<key>.<i>`.
    if (raw?.startsWith(CHUNK_MARKER)) {
      let joined = '';
      for (let i = 0; i < Number(raw.slice(CHUNK_MARKER.length)); i++) {
        joined += (await secureStore.getItemAsync(`${key}.${i}`)) ?? '';
      }
      raw = joined;
    }
    if (!raw) return;
    const jar = JSON.parse(raw) as Record<string, { value?: string } | null>;
    for (const [name, cookie] of Object.entries(jar ?? {})) {
      if (!name.endsWith('session_token') || !cookie?.value) continue;
      await secureStore.setItemAsync(PREVIOUS_SESSION_STORE_KEY, JSON.stringify({ cookie: `${name}=${cookie.value}` }));
    }
  } catch (error) {
    // Name only: a parse error message quotes the text it failed on.
    logger.warn('[install-boundary] could not keep the previous session', {
      errorName: error instanceof Error ? error.name : typeof error,
    });
  }
}

/**
 * Run once per process, BEFORE any identity gate reads the keychain. Safe to
 * call on every launch pass: every caller gets the one run, and waits for it.
 */
export function enforceInstallBoundary(): Promise<void> {
  return (enforcing ??= runInstallBoundary());
}

async function runInstallBoundary(): Promise<void> {
  try {
    // Never counts as a boundary reset and never blocks the launch.
    try {
      await secureStore.deleteItemAsync(RETIRED_DEVICE_REF_KEY);
    } catch {
      // Locked keychain: the next launch retries.
    }

    const { getSetting, setSetting } =
      require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');

    if (await getSetting(HAS_LAUNCHED_SETTING_KEY)) return;

    // POSITIVELY absent identity only: a present cached_user_id means the
    // settings table survived — an app UPDATE, never a reinstall.
    const localUserId = await getSetting('cached_user_id');
    if (!localUserId) {
      // iOS only: elsewhere the keychain does not outlive the app.
      if (Platform.OS === 'ios') await keepPreviousSession();
      let clearedAny = false;
      for (const key of BOUNDARY_CLEARED_KEYS) {
        try {
          if ((await secureStore.getItemAsync(key)) !== null) {
            await secureStore.deleteItemAsync(key);
            clearedAny = true;
          }
        } catch {
          // Unreadable slot (locked keychain): touch nothing. The marker
          // below still writes — a locked keychain on a genuinely fresh
          // install has nothing to clear anyway, and a transient lock must
          // not re-trigger the reset forever.
        }
      }
      if (clearedAny) {
        resetThisProcess = true;
        logger.warn('[install-boundary] cleared surviving credentials from a previous install', {
          cleared: true,
        });
      }
    }

    await setSetting(HAS_LAUNCHED_SETTING_KEY, '1');
  } catch (error) {
    // A failed read wipes nothing and blocks nothing; the next launch retries.
    logger.captureException(error, {
      tags: { service: 'install-boundary' },
    });
  } finally {
    // Release the sync-read quarantine on EVERY outcome, then poke the
    // session signal so better-auth's atom refetches against the
    // now-authoritative keychain: the quarantined first /get-session went out
    // cookie-less and answered null, and without this poke a normal launch
    // would sit signed-out-looking until some auth route happened to notify.
    //
    // The auth client is loaded BEFORE the release, as a foreground start loads it: a first load
    // after the release seeds the session atom from the keychain while the module is still loading
    // (a background wake reaches this line first, and that path once threw, Sentry MERA-APP-A7).
    let authClient: { $store?: { notify?: (signal: string) => void } } | undefined;
    try {
      authClient = (require('@/lib/auth-client') as { authClient: typeof authClient }).authClient;
    } catch {
      // Never block launch on the poke.
    }
    releaseAuthReadQuarantine();
    try {
      authClient?.$store?.notify?.('$sessionSignal');
    } catch {
      // Never block launch on the poke.
    }
  }
}

/** Test seam. */
export function __resetInstallBoundaryForTests(): void {
  enforcing = null;
  resetThisProcess = false;
}
