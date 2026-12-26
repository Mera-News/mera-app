import { expoClient } from "@better-auth/expo/client";
import { emailOTPClient, jwtClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import Constants from 'expo-constants';
import { CHUNK_MARKER, secureStore } from "./utils/secure-store-adapter";
import { AUTH_ENDPOINT } from "@/lib/config/endpoints";
import { logoutRevenueCat } from "./revenuecat";
import { logoutIntercom } from "./intercom";
import logger from "@/lib/logger";
import {
    clearJwtSubscriptionLock,
    isJwtSubscriptionLocked,
    isSubscriptionRequiredAuthError,
    recordJwtSubscriptionLocked,
} from "./subscription/jwt-subscription-gate";

// Scheme/slug track whatever app.config.js resolves (env override or app.json
// default). The 'app' fallbacks only fire if expoConfig is null; they are
// intentionally neutral so a renamed fork never silently writes
// `meraapp_cookie` / `meraapp_session_data` storage keys.
const scheme = Constants.expoConfig?.scheme;
const APP_SCHEME = Array.isArray(scheme) ? scheme[0] : scheme || 'app';
const APP_SLUG = Constants.expoConfig?.slug || 'app';
export const AUTH_COOKIE_KEY = `${APP_SLUG}_cookie`;
const SESSION_KEYS = [AUTH_COOKIE_KEY, `${APP_SLUG}_session_data`];

// Set by clearAuthStorage and the sign-in gate's refusal (`suspendSessionCache`) as their first step.
// A get-session reply that lands after the local wipe makes
// the expo client write the signed-out account's session back to `${APP_SLUG}_session_data`, and no
// code inside clearAuthStorage runs after a reply that lands once it has returned. So the write itself
// is dropped while this is set. A sign-in lifts it: the expo client stores the new cookie before the
// session cache; a late get-session reply carries no set-cookie, so it cannot lift it.
let sessionCacheSuspended = false;

// A stored cookie holding a live value. Sign-out writes the same keys back with empty values.
const hasLiveCookie = (raw: string): boolean => {
    try {
        return Object.values(JSON.parse(raw) ?? {}).some((c) => !!(c as { value?: string } | null)?.value);
    } catch {
        return false;
    }
};

const guardedSecureStore = {
    ...secureStore,
    setItem: (key: string, value: string) => {
        if (key === AUTH_COOKIE_KEY && hasLiveCookie(value)) sessionCacheSuspended = false;
        if (key === `${APP_SLUG}_session_data` && sessionCacheSuspended) return;
        secureStore.setItem(key, value);
    },
};

/** Drop session-cache writes until a sign-in stores a live cookie. The refusal of a wrong account needs
 *  it as much as logout: the sign-in's session refetch can land after its keys were deleted, and
 *  @better-auth/expo 1.6 restores the session atom from that cache at startup. */
export const suspendSessionCache = () => {
    sessionCacheSuspended = true;
};

export const __resetSessionCacheGuardForTests = () => {
    sessionCacheSuspended = false;
};

export const authClient = createAuthClient({
    baseURL: AUTH_ENDPOINT,
    plugins: [
        expoClient({
            scheme: APP_SCHEME,
            storagePrefix: APP_SLUG,
            storage: guardedSecureStore,
        }),
        emailOTPClient(),
        jwtClient(),
        {
            // After expoClient, so the new cookie is stored by now. Any reply but a refresh that sets
            // the session cookie is a sign-in or sign-out: the kept token is not this session's.
            id: 'account-jwt',
            fetchPlugins: [{
                id: 'account-jwt',
                name: 'account-jwt',
                hooks: {
                    onSuccess: ({ request, response }) => {
                        if (/\/(get-session|token)(\?|$)/.test(String(request.url))) return;
                        if (response.headers.get('set-cookie')?.includes('session_token')) dropAccountJwt();
                    },
                },
            }],
        },
    ],
});

// The gateway's sign-in token (JWT), in memory only: never stored, never logged.
//
// It is used until shortly before it expires. In its last RENEW_BEFORE_MS every call still gets it
// and one renewal runs behind, so a slow or failing token call costs the reader nothing while the
// old token is good. Its age is counted from when it was asked for, never by comparing its expiry
// with the phone's clock, which can be hours off.
const RENEW_BEFORE_MS = 10 * 60_000;
// Every renewal also calls /get-session, which is what extends the reader's sign-in: past a day the
// server moves the session's end a year on and stamps the phone's cookie with it. The cap keeps that
// call at least daily even if the server hands out longer-lived tokens.
const MAX_KEPT_MS = 12 * 60 * 60_000;
// For a token whose life can't be read, or without a plan in it (the server's billing read failed,
// and the gateway then counts the reader as Free).
const DOUBTFUL_KEPT_MS = 30_000;
// Between two renewals behind a good token, and the age under which a refused token is itself the
// renewal, so asking again would only loop.
const JWT_RETRY_MS = 30_000;
const JWT_TIMEOUT_MS = 30_000;

interface KeptJwt {
    token: string;
    tier: string | null;
    askedAt: number;
    /** Ages, in ms since askedAt. */
    renewFrom: number;
    usableUntil: number;
}

interface JwtRenewal {
    controller: AbortController;
    result: Promise<string | null>;
}

let _keptJwt: KeptJwt | null = null;
let _jwtRenewal: JwtRenewal | null = null;
/** Goes up when the account on this phone may have changed. */
let _jwtAccount = 0;

/** The next call asks for a new token, and one already on its way is not kept (a changed plan). */
export const invalidateJwtCache = () => {
    _keptJwt = null;
    _jwtRenewal = null;
};

/** As invalidateJwtCache, and nothing of the account that was here lands any more: no caller gets
 *  its token, and a late reply can't write its cookie over the next account's. */
function dropAccountJwt() {
    _jwtAccount += 1;
    _jwtRenewal?.controller.abort();
    invalidateJwtCache();
}

/** The server refused a call. However many are refused together, they share one renewal. */
export const dropRefusedJwt = () => {
    const age = _keptJwt ? Date.now() - _keptJwt.askedAt : 0;
    if (age >= 0 && age < JWT_RETRY_MS) return;
    _keptJwt = null;
};

/** The plan the kept token carries, null when there is none. */
export const keptJwtTier = (): string | null => _keptJwt?.tier ?? null;

function keepJwt(token: string, askedAt: number): KeptJwt {
    let tier: string | null = null;
    let life = DOUBTFUL_KEPT_MS;
    try {
        const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
        const ms = (claims.exp - claims.iat) * 1000;
        if (typeof claims.tier === 'string' && ms > 0) {
            tier = claims.tier;
            life = Math.min(ms, MAX_KEPT_MS);
        }
    } catch {
        // Unreadable: the doubtful life above.
    }
    // A token shorter than twice the margin is renewed halfway, not on every call.
    const margin = Math.min(RENEW_BEFORE_MS, life / 2);
    // The last tenth of the margin (a minute) is for a request that waits its turn before it is sent.
    return { token, tier, askedAt, renewFrom: life - margin, usableUntil: life - margin / 10 };
}

async function fetchJwt(controller: AbortController): Promise<string | null> {
    // No cookie to send (signed out, or a keychain that can't be read yet): a certain 401.
    if (!authClient.getCookie()) return null;
    const account = _jwtAccount;
    const askedAt = Date.now();
    if (_keptJwt) _keptJwt.renewFrom = askedAt - _keptJwt.askedAt + JWT_RETRY_MS;

    const bound = setTimeout(() => controller.abort(), JWT_TIMEOUT_MS);
    const fetchOptions = { signal: controller.signal };
    // disableRefresh: /token would move the session's end on the server but not the cookie's, and
    // /get-session, finding it moved, would skip the cookie. A year of that signs the reader out.
    const tokenCall = authClient.token({ query: { disableRefresh: true }, fetchOptions });
    // Beside it, never waited for: it only extends the sign-in, and the next renewal asks again.
    const sessionCall = authClient.getSession({ fetchOptions });
    void Promise.allSettled([tokenCall, sessionCall]).then(() => clearTimeout(bound));

    try {
        const { data, error } = await tokenCall;
        if (account !== _jwtAccount) return null;
        const current = _jwtRenewal?.controller === controller;
        if (error) {
            // Not captured to Sentry: an unsubscribed user being refused a
            // JWT is the system working, exactly as ai-lock.ts says of a
            // 402. Every OTHER error stays exactly as retryable as it was —
            // a lapsed session must still be able to recover.
            if (current && isSubscriptionRequiredAuthError(error)) {
                recordJwtSubscriptionLocked();
                _keptJwt = null;
            }
            return null;
        }
        if (!data?.token) return null;
        if (current) _keptJwt = keepJwt(data.token, askedAt);
        return data.token;
    } catch (e) {
        // Cut off because the account left, not a fault.
        if (account !== _jwtAccount) return null;
        logger.captureException(e, { tags: { service: 'auth-client', method: 'getJwtToken' } });
        return null;
    }
}

function renewJwt(): Promise<string | null> {
    // TERMINAL for this session, checked before ANY network call: a 403
    // SUBSCRIPTION_REQUIRED cannot change until the user buys something, and the
    // purchase paths lift the latch themselves (see jwt-subscription-gate.ts).
    if (isJwtSubscriptionLocked()) return Promise.resolve(null);
    if (_jwtRenewal) return _jwtRenewal.result;

    const renewal: JwtRenewal = { controller: new AbortController(), result: Promise.resolve(null) };
    _jwtRenewal = renewal;
    renewal.result = fetchJwt(renewal.controller).finally(() => {
        if (_jwtRenewal === renewal) _jwtRenewal = null;
    });
    return renewal.result;
}

export const getJwtToken = async (): Promise<string | null> => {
    const kept = _keptJwt;
    const age = kept ? Date.now() - kept.askedAt : 0;
    // A negative age: the phone's clock was turned back, so the real age is unknown.
    if (!kept || age < 0 || age >= kept.usableUntil) return renewJwt();
    if (age >= kept.renewFrom) void renewJwt();
    return kept.token;
};

// How long the best-effort server sign-out may hold up the LOCAL sign-out.
const SIGN_OUT_TIMEOUT_MS = 5_000;

// Clears the two keys @better-auth/expo writes, `${storagePrefix}_cookie` and
// `${storagePrefix}_session_data` (its `cookieName` and `localCacheName`).
// Called only from explicit user-initiated logout flows.
//
// THE ONLY PLACE the server sign-out happens. Callers must NOT prefix this
// with their own `await authClient.signOut()`: unguarded, that await turned a
// server outage into an aborted logout (nothing local cleared, device
// relaunched signed in). Here it is guarded and bounded instead.
export const clearAuthStorage = async () => {
    suspendSessionCache();
    dropAccountJwt();
    // The refusal belonged to the user who just left. Not folded into
    // invalidateJwtCache(), which every 401-recovery path calls — see
    // clearJwtSubscriptionLock's note.
    clearJwtSubscriptionLock();
    // Reset the RevenueCat customer to anonymous so the next signed-in user
    // doesn't inherit the previous user's entitlements.
    await logoutRevenueCat();
    // Same reasoning for the support Messenger: Intercom holds identity
    // NATIVELY, so without this the next user on this device opens Support and
    // reads the previous user's conversation. This has to sit inside
    // clearAuthStorage() rather than in the logout button, because all four
    // callers destroy local identity — logout, delete account, switch user and
    // the onboarding server-error eject — and any of them can be followed by a
    // different person signing in. logoutIntercom() is total and never
    // rejects; see its header for why that is load-bearing here.
    await logoutIntercom();
    // And Google Drive, which is the same class of problem with a worse
    // outcome: the SDK holds a Google account natively, so without this the
    // next person to sign in on this device has Drive backup already
    // "connected" — to somebody else's Drive — and their persona is uploaded
    // into a stranger's account. Required lazily and total by construction, for
    // the same reason as the Sentry call below.
    try {
        const { disconnectGoogleDrive } = require('@/lib/backup/providers/google-drive');
        await disconnectGoogleDrive();
    } catch {
        // Never block a sign-out on the storage SDK.
    }
    // Same reasoning for crash reporting: without this, every error after a
    // sign-out is attributed to the user who just left. Required imports
    // lazily — sentry-scope reaches the Zustand stores, and a static import
    // here would close the auth-client → apollo-client → auth-client cycle.
    try {
        const { applySentryUser } = require('@/lib/observability/sentry-scope');
        applySentryUser(null);
    } catch {
        // Never block a sign-out on telemetry.
    }
    // Best-effort server sign-out, guarded AND bounded. The user pressed the
    // button, so local state clears regardless of network — the inverse of the
    // never-silent-logout invariant, and the same principle: local truth wins.
    // Unbounded, a black-holed connection during an outage held this await
    // forever, the user killed the app, and the device relaunched signed in.
    // On timeout the request stays in flight harmlessly; the cookie deletion
    // below is what actually signs this device out, and the server session
    // ages out on its own.
    // The bound is cleared once the race settles: left running it holds the process open for 5 s.
    let bound: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            authClient.signOut(),
            new Promise((resolve) => {
                bound = setTimeout(resolve, SIGN_OUT_TIMEOUT_MS);
            }),
        ]);
    } catch {
        // Ignore — we still want to wipe local state below.
    } finally {
        clearTimeout(bound);
    }
    for (const key of SESSION_KEYS) {
        try {
            await secureStore.deleteItemAsync(key);
        } catch {
            // Ignore if key doesn't exist.
        }
    }
    // Again: until the cookie was gone, a caller could still get this account a new token.
    dropAccountJwt();
};

/** The session's raw keychain values, chunks included, base keys last. Rejects on an unreadable keychain. */
export const snapshotSession = async (): Promise<Map<string, string | null>> => {
    const snapshot = new Map<string, string | null>();
    for (const key of SESSION_KEYS) {
        const raw = await secureStore.getItemAsync(key);
        if (raw?.startsWith(CHUNK_MARKER)) {
            const count = Number(raw.slice(CHUNK_MARKER.length));
            for (let i = 0; i < count; i++) {
                snapshot.set(`${key}.${i}`, await secureStore.getItemAsync(`${key}.${i}`));
            }
        }
        snapshot.set(key, raw);
    }
    return snapshot;
};

/**
 * Put a snapshot back: no server call and no SDK logout, unlike clearAuthStorage.
 * A silent resume that does not stand must leave the reader's session as it found it.
 */
export const restoreSession = async (snapshot: Map<string, string | null>) => {
    suspendSessionCache();
    dropAccountJwt();
    for (const [key, raw] of snapshot) {
        try {
            await (raw === null ? secureStore.deleteItemAsync(key) : secureStore.setItemAsync(key, raw));
        } catch {
            // Keychain hiccup: the launch gate's account check decides from what is there.
        }
    }
    // Again: a token asked for during the writes can be the other session's.
    dropAccountJwt();
};
