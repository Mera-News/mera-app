// Seam test for device sign-in (lib/device-auth.ts): nonce, App Attest / Play Integrity, the dev
// bypass and the refusal recoveries. Real auth client, secure store and SHA-256 against the mock
// auth service; the only mocks are the attestation SDK wrapper, ANDROID_ID and the logger.
import { createHash } from 'node:crypto';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
    APP_ATTEST_KEY_ID_STORE_KEY,
    APP_ATTEST_KEY_PROVEN_STORE_KEY,
    DEVICE_ID_STORE_KEY,
    bindIntegrityNonce,
    clearDeviceAuthCredentials,
    deviceSignInAvailability,
    deviceSignInPath,
    signInWithDevice,
} from '@/lib/device-auth';
import { authClient } from '@/lib/auth-client';
import logger from '@/lib/logger';
import { __resetLegalConsentLatchForTests } from '@/components/custom/auth/legal-consent';
import { __resetIdentityStateForTests } from '@/lib/security/identity-gate';
import { __resetAuthReadQuarantineForTests, releaseAuthReadQuarantine } from '@/lib/security/install-boundary-latch';
import { __resetInstallBoundaryForTests } from '@/lib/security/install-boundary';
import { secureStore } from '@/lib/utils/secure-store-adapter';
import { __resetDeviceAttestForTests } from '@/modules/mera-device-attest';
import {
    FIXTURE_ACCOUNT,
    HttpResponse,
    advanceUntilDone,
    failSecureStore,
    http,
    secureStoreDump,
    server,
    signInFixtureAccount,
    useFakeClock,
} from '@/test/helpers';

// The attestation SDK wrapper is the device edge. Its error classifiers stay real, because the
// code mapping under test lives in them.
const mockAttest = {
    isSupported: jest.fn(),
    generateKey: jest.fn(),
    attestKey: jest.fn(),
    generateAssertion: jest.fn(),
    requestIntegrityToken: jest.fn(),
};
jest.mock('@/modules/mera-device-attest', () => ({
    ...jest.requireActual('@/modules/mera-device-attest'),
    isSupported: (...a: unknown[]) => mockAttest.isSupported(...a),
    generateKey: (...a: unknown[]) => mockAttest.generateKey(...a),
    attestKey: (...a: unknown[]) => mockAttest.attestKey(...a),
    generateAssertion: (...a: unknown[]) => mockAttest.generateAssertion(...a),
    requestIntegrityToken: (...a: unknown[]) => mockAttest.requestIntegrityToken(...a),
}));

const mockAndroidId = jest.fn();
jest.mock('expo-application', () => ({ getAndroidId: () => mockAndroidId() }));

// Every method is a jest.fn, so the log lines and captures are assertable.
jest.mock('@/lib/logger', () => {
    const fns: Record<string, jest.Mock> = {};
    const logger = new Proxy({}, { get: (_t, key: string) => (fns[key] ??= jest.fn()) });
    return { __esModule: true, default: logger };
});

const SLUG = Constants.expoConfig?.slug || 'app';
const KEY_SLOT = APP_ATTEST_KEY_ID_STORE_KEY;
const PROVEN_SLOT = APP_ATTEST_KEY_PROVEN_STORE_KEY;
const RETIRED_REF_SLOT = `${SLUG}_device_ref`;
const ME = FIXTURE_ACCOUNT.userId;
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb';

const sha256Base64 = (input: string) => createHash('sha256').update(input).digest('base64');
const dump = () => secureStoreDump();
const seed = (slots: Record<string, string>) => Promise.all(Object.entries(slots).map(([k, v]) => secureStore.setItemAsync(k, v)));
const log = logger as unknown as Record<string, jest.Mock>;

// ─── What the app sent to /device/* ──────────────────────────────────────────

interface Sent {
    path: string;
    body: Promise<any>;
}
const sent: Sent[] = [];
const onRequest = ({ request }: { request: Request }) => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/auth/device/')) return;
    sent.push({ path: pathname.replace('/api/auth', ''), body: request.clone().json().catch(() => undefined) });
};
const bodiesTo = (path: string) => Promise.all(sent.filter((s) => s.path === path).map((s) => s.body));
const countTo = (path: string) => sent.filter((s) => s.path === path).length;
const noncePurposes = async () => (await bodiesTo('/device/nonce')).map((b) => b.purpose);

// ─── What the server answers ─────────────────────────────────────────────────

const rejection = (status: number, code: string) => HttpResponse.json({ code, message: code }, { status });
const SIGN_IN = (platform: 'ios' | 'android' | 'dev') => `*/api/auth/device/sign-in/${platform}`;
const ATTEST_IOS = '*/api/auth/device/attest/ios';

/** Answers the nth call (1-based) of the route with `answers[n-1]`, then the default handler. */
function answerInOrder(url: string, ...answers: (() => Response | undefined)[]) {
    let call = 0;
    server.use(http.post(url, () => answers[call++]?.()));
}

beforeEach(() => {
    jest.clearAllMocks();
    __resetIdentityStateForTests();
    __resetLegalConsentLatchForTests();
    __resetAuthReadQuarantineForTests();
    __resetInstallBoundaryForTests();
    __resetDeviceAttestForTests();
    releaseAuthReadQuarantine();

    (Platform as { OS: string }).OS = 'ios';
    delete process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN;
    delete process.env.EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT;

    mockAttest.isSupported.mockReset().mockResolvedValue(true);
    mockAttest.generateKey.mockReset().mockResolvedValue('key-1');
    mockAttest.attestKey.mockReset().mockResolvedValue('attestation-b64');
    mockAttest.generateAssertion.mockReset().mockResolvedValue('assertion-b64');
    mockAttest.requestIntegrityToken.mockReset().mockResolvedValue('integrity-token');
    mockAndroidId.mockReset().mockReturnValue('android-hw-1');

    sent.length = 0;
    server.events.on('request:start', onRequest);
});

afterEach(() => {
    server.events.removeListener('request:start', onRequest);
    (Platform as { OS: string }).OS = 'ios';
});

describe('iOS first-run enrollment', () => {
    it('enrolls (nonce, generateKey, attest, POST) then signs in with a FRESH nonce', async () => {
        let storedWhenAttestArrived: string | undefined = 'unset';
        server.use(
            http.post(ATTEST_IOS, () => {
                storedWhenAttestArrived = dump()[KEY_SLOT];
            }),
        );

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'success', userId: ME, trialAvailable: false, minted: false });

        // Enrollment used one nonce (purpose attest); sign-in used another (purpose assert).
        expect(await noncePurposes()).toEqual(['attest', 'assert']);
        const [attestBody] = await bodiesTo('/device/attest/ios');
        const [signInBody] = await bodiesTo('/device/sign-in/ios');
        expect(attestBody).toEqual({ keyId: 'key-1', attestation: 'attestation-b64', nonce: attestBody.nonce });
        expect(signInBody).toEqual({ keyId: 'key-1', assertion: 'assertion-b64', nonce: signInBody.nonce });
        expect(signInBody.nonce).not.toBe(attestBody.nonce);

        // The nonce IS the client data: the native calls get its hash, the bodies carry it raw.
        expect(mockAttest.attestKey).toHaveBeenCalledWith('key-1', sha256Base64(attestBody.nonce));
        expect(mockAttest.generateAssertion).toHaveBeenCalledWith('key-1', sha256Base64(signInBody.nonce));

        // The keyId is persisted only after the server accepted the attestation.
        expect(storedWhenAttestArrived).toBeUndefined();
        expect(dump()[KEY_SLOT]).toBe('key-1');
    });

    it('does not persist the keyId when the server rejects the attestation', async () => {
        server.use(http.post(ATTEST_IOS, () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(dump()[KEY_SLOT]).toBeUndefined();
        expect(countTo('/device/sign-in/ios')).toBe(0);
    });
});

describe('iOS resume', () => {
    it('skips enrollment when a keyId is stored', async () => {
        await seed({ [KEY_SLOT]: 'stored-key' });

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: ME });
        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(mockAttest.attestKey).not.toHaveBeenCalled();
        expect(countTo('/device/attest/ios')).toBe(0);
        expect(await noncePurposes()).toEqual(['assert']);
        expect(mockAttest.generateAssertion).toHaveBeenCalledWith('stored-key', expect.any(String));
    });

    it('a keychain READ failure aborts as retryable: it must never re-enroll', async () => {
        await seed({ [KEY_SLOT]: 'stored-key' });
        failSecureStore(KEY_SLOT, 'get');

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'unknown' });
        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(countTo('/device/attest/ios')).toBe(0);
    });

    it('a successful resume marks the stored key proven', async () => {
        await seed({ [KEY_SLOT]: 'stored-key' });

        await signInWithDevice();

        expect(dump()[PROVEN_SLOT]).toBe('stored-key');
    });
});

describe('iOS invalid-key recovery', () => {
    const invalidKey = () => Object.assign(new Error('invalid key'), { code: 'ERR_ATTEST_INVALID_KEY' });

    it('clears the dead keyId and restarts from generateKey', async () => {
        await seed({ [KEY_SLOT]: 'dead-key' });
        mockAttest.generateAssertion.mockRejectedValueOnce(invalidKey());
        mockAttest.generateKey.mockResolvedValue('key-2');

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: ME });
        expect((await bodiesTo('/device/attest/ios'))[0]).toMatchObject({ keyId: 'key-2' });
        expect(dump()[KEY_SLOT]).toBe('key-2');
        expect(mockAttest.generateAssertion).toHaveBeenLastCalledWith('key-2', expect.any(String));
    });

    it('does not loop: an invalid key right after enrollment fails instead of re-enrolling', async () => {
        mockAttest.generateAssertion.mockRejectedValue(invalidKey());

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'unknown' });
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
    });
});

describe('Android', () => {
    beforeEach(() => {
        (Platform as { OS: string }).OS = 'android';
    });

    /** What the app asked Play Integrity to bind, recomputed from the nonce it sent the server. */
    const bound = (nonce: string, deviceId: string) =>
        createHash('sha256').update(`${nonce}|${deviceId}`).digest('base64url');

    it('sends ANDROID_ID as the deviceId and binds it into the Play Integrity nonce', async () => {
        process.env.EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT = '123456';

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: ME });
        expect(await noncePurposes()).toEqual(['integrity']);
        const [body] = await bodiesTo('/device/sign-in/android');
        // The body keeps the RAW server nonce; the token was requested over the bound value.
        expect(body).toEqual({ integrityToken: 'integrity-token', nonce: body.nonce, deviceId: 'android-hw-1' });
        expect(mockAttest.requestIntegrityToken).toHaveBeenCalledWith(bound(body.nonce, 'android-hw-1'), '123456');
    });

    it.each([
        ['throws', () => { throw new Error('unavailable'); }],
        ['returns an empty string', () => ''],
        ['returns null', () => null],
    ])('falls back to a stored UUID when getAndroidId %s', async (_label, impl) => {
        mockAndroidId.mockImplementation(impl);

        await signInWithDevice();

        const [body] = await bodiesTo('/device/sign-in/android');
        expect(body.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        // The fallback id is the one bound into the token, and it is kept for the next attempt.
        expect(mockAttest.requestIntegrityToken).toHaveBeenCalledWith(bound(body.nonce, body.deviceId), null);
        expect(dump()[DEVICE_ID_STORE_KEY]).toBe(body.deviceId);
    });

    it('omits the cloud project number when the env var is unset', async () => {
        await signInWithDevice();

        expect(mockAttest.requestIntegrityToken).toHaveBeenCalledWith(expect.any(String), null);
    });

    it('resolves the deviceId BEFORE requesting the token', async () => {
        const order: string[] = [];
        mockAndroidId.mockImplementation(() => {
            order.push('deviceId');
            return 'android-hw-1';
        });
        mockAttest.requestIntegrityToken.mockImplementation(async () => {
            order.push('token');
            return 'integrity-token';
        });

        await signInWithDevice();

        expect(order).toEqual(['deviceId', 'token']);
    });

    it('a 403 on an ANDROID_ID device never retries: severing cannot change its record key', async () => {
        server.use(http.post(SIGN_IN('android'), () => rejection(403, 'ACCOUNT_DELETED')));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'unknown' });
        expect(countTo('/device/sign-in/android')).toBe(1);
    });

    it('the body carries no deviceRef', async () => {
        await signInWithDevice();

        const [body] = await bodiesTo('/device/sign-in/android');
        expect(Object.keys(body).sort()).toEqual(['deviceId', 'integrityToken', 'nonce']);
    });
});

describe('Play Integrity classification', () => {
    const integrityRejection = (code: number) =>
        Object.assign(new Error(`Play Integrity token request failed: Integrity API error (${code}): x.`), {
            code: 'ERR_ATTEST_INTEGRITY_FAILED',
        });

    beforeEach(() => {
        (Platform as { OS: string }).OS = 'android';
    });

    it.each([-1, -2, -6, -9, -14, -15])(
        'code %i (this environment can never attest) is the quiet UNSUPPORTED outcome, no capture',
        async (code) => {
            mockAttest.requestIntegrityToken.mockRejectedValue(integrityRejection(code));

            const result = await signInWithDevice();

            expect(result).toEqual({ status: 'unsupported' });
            expect(log.captureException).not.toHaveBeenCalled();
            expect(log.captureMessage).not.toHaveBeenCalled();
            // At most the one structured warn line.
            expect(log.warn.mock.calls.length).toBeLessThanOrEqual(1);
        },
    );

    it.each([-8, -12, -17, -100])('code %i is retryable attestation-unavailable, captured as a warning', async (code) => {
        useFakeClock(Date.now());
        mockAttest.requestIntegrityToken.mockRejectedValue(integrityRejection(code));

        const result = await advanceUntilDone(signInWithDevice());

        expect(result).toEqual({ status: 'failed', reason: 'attestation-unavailable' });
        // The one automatic retry ran and failed too.
        expect(mockAttest.requestIntegrityToken).toHaveBeenCalledTimes(2);
        expect(log.captureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ level: 'warning', fingerprint: ['play-integrity-transient'] }),
        );
    });

    // MERA-APP-8F: a transient code fails one attempt; a second one a moment later usually passes.
    it('a transient code retries once, after a pause, with a fresh nonce, and is not captured', async () => {
        useFakeClock(Date.now());
        const at: number[] = [];
        mockAttest.requestIntegrityToken.mockImplementation(async () => {
            at.push(Date.now());
            if (at.length === 1) throw integrityRejection(-12);
            return 'integrity-token';
        });

        const result = await advanceUntilDone(signInWithDevice());

        expect(result).toMatchObject({ status: 'success', userId: ME });
        expect(at).toHaveLength(2);
        expect(at[1] - at[0]).toBeGreaterThanOrEqual(1500);
        expect(await noncePurposes()).toEqual(['integrity', 'integrity']);
        const [first, second] = mockAttest.requestIntegrityToken.mock.calls.map((c) => c[0]);
        expect(first).not.toBe(second);
        expect(log.captureException).not.toHaveBeenCalled();
    });

    it('a non-transient code is never retried', async () => {
        mockAttest.requestIntegrityToken.mockRejectedValue(integrityRejection(-3));

        await signInWithDevice();

        expect(mockAttest.requestIntegrityToken).toHaveBeenCalledTimes(1);
    });

    // MERA-APP-6P: the phone was offline, which is no fault of ours to report.
    it('NETWORK_ERROR (-3) is a network failure, not captured', async () => {
        mockAttest.requestIntegrityToken.mockRejectedValue(integrityRejection(-3));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });
        expect(log.captureException).not.toHaveBeenCalled();
    });

    it('a misuse code (-10, bad nonce) keeps the retryable unknown failure, captured', async () => {
        mockAttest.requestIntegrityToken.mockRejectedValue(integrityRejection(-10));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'unknown' });
        expect(log.captureException).toHaveBeenCalled();
    });

    it('a code in the text of some other error is not classified', async () => {
        mockAttest.requestIntegrityToken.mockRejectedValue(new Error('Integrity API error (-1): x.'));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'unknown' });
    });

    it('the existing isSupported=false path is unchanged: unsupported, no network', async () => {
        mockAttest.isSupported.mockResolvedValue(false);

        await expect(signInWithDevice()).resolves.toEqual({ status: 'unsupported' });
        expect(sent).toHaveLength(0);
    });
});

// MERA-APP-9S: DCError.unknownSystemFailure (ERR_ATTEST_UNKNOWN), seen on App Review devices.
describe('App Attest unknown system failure', () => {
    const unknownFailure = () =>
        Object.assign(new Error('App Attest failed with an unknown error'), { code: 'ERR_ATTEST_UNKNOWN' });

    it('retries once after a pause and signs in, with nothing captured', async () => {
        useFakeClock(Date.now());
        mockAttest.attestKey.mockRejectedValueOnce(unknownFailure());

        const result = await advanceUntilDone(signInWithDevice());

        expect(result).toMatchObject({ status: 'success', userId: ME });
        expect(mockAttest.attestKey).toHaveBeenCalledTimes(2);
        expect(log.captureException).not.toHaveBeenCalled();
    });

    it('a second failure is the temporary attestation-unavailable, captured as a warning', async () => {
        useFakeClock(Date.now());
        mockAttest.attestKey.mockRejectedValue(unknownFailure());

        const result = await advanceUntilDone(signInWithDevice());

        expect(result).toEqual({ status: 'failed', reason: 'attestation-unavailable' });
        expect(mockAttest.attestKey).toHaveBeenCalledTimes(2);
        expect(log.captureException).toHaveBeenCalledTimes(1);
        expect(log.captureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ level: 'warning', fingerprint: ['app-attest-unknown'] }),
        );
    });
});

describe('bindIntegrityNonce (contract shared with the server)', () => {
    it('matches the shared test vector with a REAL SHA-256', async () => {
        const bound = await bindIntegrityNonce('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', '9774d56d682e549c');

        expect(bound).toBe('5E2pe4wGK3Y4kgsLKC7K_V4VgNADSzrL2Z2XA7p6iNY');
        // Play Integrity: web-safe, no-wrap base64, 16..500 bytes.
        expect(bound).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('turns standard base64 into web-safe base64 with no padding', async () => {
        const inputs = Array.from({ length: 200 }, (_, i) => [`nonce-${i}`, `device-${i}`] as const);
        const standard = inputs.map(([n, d]) => sha256Base64(`${n}|${d}`));
        // Not vacuous: among these digests there are ones carrying '+', '/' and the '=' pad.
        expect(standard.some((s) => s.includes('+'))).toBe(true);
        expect(standard.some((s) => s.includes('/'))).toBe(true);
        expect(standard.every((s) => s.endsWith('='))).toBe(true);

        for (const [i, [n, d]] of inputs.entries()) {
            const bound = await bindIntegrityNonce(n, d);
            expect(bound).toBe(standard[i].replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
            expect(bound).toMatch(/^[A-Za-z0-9_-]{43}$/);
        }
    });
});

describe('deviceSignInPath and availability', () => {
    it('iOS with native support is app-attest', async () => {
        await expect(deviceSignInPath()).resolves.toBe('app-attest');
    });

    it('Android with a readable ANDROID_ID is play-integrity', async () => {
        (Platform as { OS: string }).OS = 'android';
        await expect(deviceSignInPath()).resolves.toBe('play-integrity');
    });

    it('Android without ANDROID_ID is the uuid fallback', async () => {
        (Platform as { OS: string }).OS = 'android';
        mockAndroidId.mockReturnValue('');
        await expect(deviceSignInPath()).resolves.toBe('play-integrity-uuid');
    });

    it('unsupported with a dev token is dev-bypass, without one unavailable', async () => {
        mockAttest.isSupported.mockResolvedValue(false);
        await expect(deviceSignInPath()).resolves.toBe('unavailable');
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
        await expect(deviceSignInPath()).resolves.toBe('dev-bypass');
    });

    it('availability is native when supported', async () => {
        await expect(deviceSignInAvailability()).resolves.toBe('native');
    });

    it('availability is dev-bypass when unsupported but the token is set', async () => {
        mockAttest.isSupported.mockResolvedValue(false);
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
        await expect(deviceSignInAvailability()).resolves.toBe('dev-bypass');
    });

    it('availability is unavailable when unsupported and no token', async () => {
        mockAttest.isSupported.mockResolvedValue(false);
        await expect(deviceSignInAvailability()).resolves.toBe('unavailable');
    });
});

describe('the sign-in response', () => {
    it('an older server that omits trialAvailable reads as null, and the optional fields are ignored', async () => {
        server.use(http.post(SIGN_IN('ios'), () => HttpResponse.json({ user: { id: OTHER } })));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'success', userId: OTHER, trialAvailable: null, minted: false });
    });
});

describe('retired deviceRef', () => {
    it('is never read, sent or stored, even when a leftover is stored and an old server returns one', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [RETIRED_REF_SLOT]: 'ref-stored' });
        const reads = jest.spyOn(secureStore, 'getItemAsync');
        server.use(
            http.post(SIGN_IN('ios'), () =>
                HttpResponse.json({ user: { id: ME }, deviceRef: 'ref-fresh', trialAvailable: true }),
            ),
        );

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: ME, trialAvailable: true });
        expect((await bodiesTo('/device/sign-in/ios'))[0]).not.toHaveProperty('deviceRef');
        expect(reads).not.toHaveBeenCalledWith(RETIRED_REF_SLOT);
        // Not overwritten with the one the server sent.
        expect(dump()[RETIRED_REF_SLOT]).toBe('ref-stored');
        reads.mockRestore();
    });
});

describe('refusal recovery (S10)', () => {
    const ok = (id: string = ME) => () => HttpResponse.json({ user: { id }, minted: false });

    it.each(['DEVICE_ATTESTATION_FAILED', 'ACCOUNT_DELETED'])(
        'a stored credential refused with 403 %s severs and re-enrolls ONCE, then succeeds',
        async (code) => {
            await seed({ [KEY_SLOT]: 'stored-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
            answerInOrder(SIGN_IN('ios'), () => rejection(403, code), ok(OTHER));
            mockAttest.generateKey.mockResolvedValue('key-2');

            const result = await signInWithDevice();

            expect(result).toMatchObject({ status: 'success', userId: OTHER });
            // Severed: the account slots were cleared before the retry...
            expect(dump()[DEVICE_ID_STORE_KEY]).toBeUndefined();
            // ...and the retry enrolled a fresh key exactly once.
            expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
            expect(dump()[KEY_SLOT]).toBe('key-2');
            expect(countTo('/device/sign-in/ios')).toBe(2);
            // Every re-entry fetches a fresh nonce: assert, attest, assert.
            expect(await noncePurposes()).toEqual(['assert', 'attest', 'assert']);
        },
    );

    it('a PROVEN key the server no longer has a record for (403 after deletion) re-enrolls', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key' });
        answerInOrder(SIGN_IN('ios'), () => rejection(403, 'DEVICE_ATTESTATION_FAILED'), ok(OTHER));
        mockAttest.generateKey.mockResolvedValue('key-2');

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: OTHER });
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
        expect(dump()[KEY_SLOT]).toBe('key-2');
    });

    it('recovers once and ONLY once: a second 403 surfaces as failure', async () => {
        await seed({ [KEY_SLOT]: 'stored-key' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(403, 'DEVICE_ATTESTATION_FAILED')));
        mockAttest.generateKey.mockResolvedValue('key-2');

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
        expect(countTo('/device/sign-in/ios')).toBe(2);
    });

    it('a 400 DEVICE_ATTESTATION_FAILED on a proven key never clears anything', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(dump()).toMatchObject({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
        expect(mockAttest.generateKey).not.toHaveBeenCalled();
    });

    it('a fresh install (nothing stored) never retries on 403', async () => {
        server.use(http.post(SIGN_IN('ios'), () => rejection(403, 'DEVICE_ATTESTATION_FAILED')));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(countTo('/device/sign-in/ios')).toBe(1);
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
    });

    it('503 and a dropped connection never sever the device binding', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(503, 'DEVICE_ATTESTATION_UNAVAILABLE')));
        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'attestation-unavailable' });

        server.use(http.post(SIGN_IN('ios'), () => HttpResponse.error()));
        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });

        expect(dump()).toMatchObject({ [KEY_SLOT]: 'stored-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
    });
});

describe('virgin-key assert rejection (rejected-enrollment recovery)', () => {
    const rejectAssert = () => rejection(400, 'DEVICE_ATTESTATION_FAILED');

    beforeEach(() => {
        mockAttest.generateKey.mockResolvedValue('key-2');
    });

    it('a 400 on a VIRGIN stored key severs the KEY only and re-enrolls once, then succeeds and marks proven', async () => {
        await seed({ [KEY_SLOT]: 'virgin-key', [DEVICE_ID_STORE_KEY]: 'old-device' });
        answerInOrder(SIGN_IN('ios'), rejectAssert, () => HttpResponse.json({ user: { id: OTHER } }));

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: OTHER });
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
        expect(countTo('/device/sign-in/ios')).toBe(2);
        expect(dump()[KEY_SLOT]).toBe('key-2');
        expect(dump()[PROVEN_SLOT]).toBe('key-2');
        // The account binding itself is untouched: only the key was severed.
        expect(dump()[DEVICE_ID_STORE_KEY]).toBe('old-device');
    });

    it('recovers once and ONLY once: a persistent 400 surfaces as attestation-denied', async () => {
        await seed({ [KEY_SLOT]: 'virgin-key' });
        server.use(http.post(SIGN_IN('ios'), rejectAssert));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(mockAttest.generateKey).toHaveBeenCalledTimes(1);
    });

    it('a 400 on a PROVEN key does NOT sever: a once-working binding is never destroyed on a denial', async () => {
        await seed({ [KEY_SLOT]: 'proven-key', [PROVEN_SLOT]: 'proven-key' });
        server.use(http.post(SIGN_IN('ios'), rejectAssert));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(dump()[KEY_SLOT]).toBe('proven-key');
    });

    it('an unreadable proven marker counts as proven: never sever on uncertainty', async () => {
        await seed({ [KEY_SLOT]: 'maybe-proven', [PROVEN_SLOT]: 'maybe-proven' });
        failSecureStore(PROVEN_SLOT, 'get');
        server.use(http.post(SIGN_IN('ios'), rejectAssert));

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'failed', reason: 'attestation-denied' });
        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(dump()[KEY_SLOT]).toBe('maybe-proven');
    });
});

describe('dev bypass', () => {
    beforeEach(() => {
        mockAttest.isSupported.mockResolvedValue(false);
    });

    it('is used when the env token is set in a dev build; persists a stable deviceId', async () => {
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';

        const result = await signInWithDevice();

        expect(result).toEqual({ status: 'success', userId: ME, trialAvailable: false, minted: false });
        const [body] = await bodiesTo('/device/sign-in/dev');
        expect(body).toEqual({ token: 'dev-token', deviceId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
        expect(dump()[DEVICE_ID_STORE_KEY]).toBe(body.deviceId);
        expect(Object.keys(body)).not.toContain('deviceRef');
    });

    it('reuses the persisted deviceId on later sign-ins', async () => {
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
        await seed({ [DEVICE_ID_STORE_KEY]: 'persisted-id' });

        await signInWithDevice();

        expect(await bodiesTo('/device/sign-in/dev')).toEqual([{ token: 'dev-token', deviceId: 'persisted-id' }]);
        expect(dump()[DEVICE_ID_STORE_KEY]).toBe('persisted-id');
    });

    it('unsupported with NO token reports unsupported and never touches the network', async () => {
        await expect(signInWithDevice()).resolves.toEqual({ status: 'unsupported' });
        expect(sent).toHaveLength(0);
    });

    it('wins over native attestation in a dev build: the token decides, not the phone', async () => {
        mockAttest.isSupported.mockResolvedValue(true);
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success', userId: ME });

        expect(countTo('/device/sign-in/dev')).toBe(1);
        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(mockAttest.generateAssertion).not.toHaveBeenCalled();
        await expect(deviceSignInPath()).resolves.toBe('dev-bypass');
        await expect(deviceSignInAvailability()).resolves.toBe('dev-bypass');
    });

    describe('in a release build (__DEV__ false)', () => {
        const g = globalThis as unknown as { __DEV__: boolean };
        beforeEach(() => {
            g.__DEV__ = false;
            process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
        });
        afterEach(() => {
            g.__DEV__ = true;
        });

        it('ignores the token: a phone that cannot attest is unsupported, with no network', async () => {
            await expect(signInWithDevice()).resolves.toEqual({ status: 'unsupported' });
            await expect(deviceSignInPath()).resolves.toBe('unavailable');
            await expect(deviceSignInAvailability()).resolves.toBe('unavailable');
            expect(sent).toHaveLength(0);
        });

        it('ignores the token on a phone that can attest: native sign-in', async () => {
            mockAttest.isSupported.mockResolvedValue(true);
            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });
            expect(countTo('/device/sign-in/dev')).toBe(0);
            expect(countTo('/device/sign-in/ios')).toBe(1);
        });
    });
});

describe('server error handling', () => {
    it('maps 400 DEVICE_ATTESTATION_FAILED on sign-in to attestation-denied', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'attestation-denied' });
    });

    it('maps 503 DEVICE_ATTESTATION_UNAVAILABLE to attestation-unavailable', async () => {
        server.use(http.post(ATTEST_IOS, () => rejection(503, 'DEVICE_ATTESTATION_UNAVAILABLE')));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'attestation-unavailable' });
    });

    it('maps ERR_ATTEST_SERVER_UNAVAILABLE from the native side to attestation-unavailable', async () => {
        mockAttest.attestKey.mockRejectedValue(Object.assign(new Error('apple'), { code: 'ERR_ATTEST_SERVER_UNAVAILABLE' }));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'attestation-unavailable' });
    });

    it('maps ERR_ATTEST_UNSUPPORTED from the native side to unsupported', async () => {
        mockAttest.generateKey.mockRejectedValue(Object.assign(new Error('no'), { code: 'ERR_ATTEST_UNSUPPORTED' }));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'unsupported' });
    });

    it('maps any other server rejection to unknown, reported once', async () => {
        server.use(http.post(ATTEST_IOS, () => rejection(500, 'BOOM')));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'unknown' });
        expect(log.captureMessage).toHaveBeenCalledWith(
            'Device sign-in rejected by server',
            expect.objectContaining({ level: 'warning', extra: expect.objectContaining({ status: 500, code: 'BOOM' }) }),
        );
    });

    it('a response without a nonce is a malformed-response failure, not a crash', async () => {
        server.use(http.post('*/api/auth/device/nonce', () => HttpResponse.json({})));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'unknown' });
    });

    it('a sign-in response without a user id is a malformed-response failure', async () => {
        server.use(http.post(SIGN_IN('ios'), () => HttpResponse.json({ user: {} })));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'unknown' });
    });

    it('maps a transport throw (offline) to a retryable network failure', async () => {
        server.use(http.post('*/api/auth/device/nonce', () => HttpResponse.error()));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });
    });

    it("reads Expo's own fetch failure, which is no TypeError, as the network, and does not report it", async () => {
        const { FetchError } = jest.requireActual('expo/src/winter/fetch/FetchErrors');
        // Jest runs on Node's fetch, and the auth client keeps the one it found: raised from the next step instead.
        mockAttest.generateKey.mockRejectedValueOnce(new FetchError('Could not connect to the server.'));

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });
        expect(log.captureException).not.toHaveBeenCalled();
    });

    it('every failure logs ONE structured line, with no nonce in it (F4)', async () => {
        await seed({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        await signInWithDevice();

        expect(log.warn).toHaveBeenCalledTimes(1);
        const [message, context] = log.warn.mock.calls[0];
        expect(message).toBe('[device-auth] sign-in failed');
        expect(context).toMatchObject({
            status: 'failed',
            reason: 'attestation-denied',
            path: '/device/sign-in/ios',
            httpStatus: 400,
            code: 'DEVICE_ATTESTATION_FAILED',
        });
        const [{ nonce }] = await bodiesTo('/device/sign-in/ios');
        const serialized = JSON.stringify(log.warn.mock.calls[0]);
        expect(serialized).not.toContain(nonce);
    });

    it('a failed dev-bypass sign-in never logs the token (F4)', async () => {
        mockAttest.isSupported.mockResolvedValue(false);
        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'super-secret-dev-token';
        server.use(http.post(SIGN_IN('dev'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        await signInWithDevice();

        expect(log.warn).toHaveBeenCalledTimes(1);
        expect(log.warn.mock.calls[0][1]).toMatchObject({ path: '/device/sign-in/dev', httpStatus: 400 });
        expect(JSON.stringify(log.warn.mock.calls[0])).not.toContain('super-secret-dev-token');
    });

    it('a retry starts over with a FRESH nonce', async () => {
        // A proven key, so the 400 surfaces directly and two attempts are exactly two nonces.
        await seed({ [KEY_SLOT]: 'stored-key', [PROVEN_SLOT]: 'stored-key' });
        server.use(http.post(SIGN_IN('ios'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED')));

        await signInWithDevice();
        await signInWithDevice();

        const hashes = mockAttest.generateAssertion.mock.calls.map(([, hash]) => hash);
        expect(hashes).toHaveLength(2);
        expect(hashes[0]).not.toEqual(hashes[1]);
        expect(countTo('/device/nonce')).toBe(2);
    });
});

describe('clearDeviceAuthCredentials (S10: deletion severs, logout preserves)', () => {
    const SLOTS = [KEY_SLOT, PROVEN_SLOT, DEVICE_ID_STORE_KEY, RETIRED_REF_SLOT];

    it('deletes the account credentials and any retired deviceRef leftover, and nothing else', async () => {
        await seed({ ...Object.fromEntries(SLOTS.map((k) => [k, 'x'])), [`${SLUG}_cookie`]: 'session' });

        await clearDeviceAuthCredentials();

        for (const slot of SLOTS) expect(dump()[slot]).toBeUndefined();
        expect(dump()[`${SLUG}_cookie`]).toBe('session');
    });

    it('is total: one failing delete does not stop the others, and it is logged by slot only', async () => {
        await seed(Object.fromEntries(SLOTS.map((k) => [k, 'x'])));
        failSecureStore(KEY_SLOT, 'delete', new Error('keychain locked'));

        await expect(clearDeviceAuthCredentials()).resolves.toBeUndefined();

        expect(dump()[KEY_SLOT]).toBe('x');
        for (const slot of SLOTS.filter((s) => s !== KEY_SLOT)) expect(dump()[slot]).toBeUndefined();
        expect(log.warn).toHaveBeenCalledTimes(1);
        expect(log.warn).toHaveBeenCalledWith('[device-auth] could not clear a device credential', {
            slot: 'appattest_key_id',
            errorName: 'Error',
        });
    });
});

describe('resumeOnly', () => {
    const notBound = () => rejection(409, 'DEVICE_NOT_BOUND');
    const resume = () => signInWithDevice({ resumeOnly: true });

    it('sends the literal flag on iOS with the same assertion and a fresh nonce', async () => {
        await seed({ [KEY_SLOT]: 'key-1' });

        expect((await resume()).status).toBe('success');

        const [body] = await bodiesTo('/device/sign-in/ios');
        expect(body).toEqual({ keyId: 'key-1', assertion: 'assertion-b64', nonce: body.nonce, resumeOnly: true });
    });

    it('sends the literal flag on Android and on the dev route', async () => {
        (Platform as { OS: string }).OS = 'android';
        await resume();
        expect((await bodiesTo('/device/sign-in/android'))[0].resumeOnly).toBe(true);

        process.env.EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN = 'dev-token';
        await resume();
        expect((await bodiesTo('/device/sign-in/dev'))[0].resumeOnly).toBe(true);
    });

    it('a plain sign-in never carries it', async () => {
        await seed({ [KEY_SLOT]: 'key-1' });
        await signInWithDevice();
        expect((await bodiesTo('/device/sign-in/ios'))[0]).not.toHaveProperty('resumeOnly');
    });

    it('409 DEVICE_NOT_BOUND is a quiet not-bound, with no capture', async () => {
        await seed({ [KEY_SLOT]: 'key-1' });
        answerInOrder(SIGN_IN('ios'), notBound);

        expect(await resume()).toEqual({ status: 'failed', reason: 'not-bound' });

        expect(countTo('/device/sign-in/ios')).toBe(1);
        expect(log.captureMessage).not.toHaveBeenCalled();
    });

    it('with no stored key it enrolls nothing and posts nothing', async () => {
        expect(await resume()).toEqual({ status: 'failed', reason: 'not-bound' });

        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(sent).toEqual([]);
    });

    it('a key the OS lost stays a failure: no new key', async () => {
        await seed({ [KEY_SLOT]: 'key-1', [PROVEN_SLOT]: 'key-1' });
        mockAttest.generateAssertion.mockRejectedValue(Object.assign(new Error('gone'), { code: 'ERR_ATTEST_INVALID_KEY' }));

        expect(await resume()).toEqual({ status: 'failed', reason: 'not-bound' });

        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(dump()[KEY_SLOT]).toBe('key-1');
    });

    it('a 400 on a virgin key keeps the key: the key recovery is for a tap, not a wake', async () => {
        await seed({ [KEY_SLOT]: 'key-1' });
        answerInOrder(SIGN_IN('ios'), () => rejection(400, 'DEVICE_ATTESTATION_FAILED'));

        expect(await resume()).toEqual({ status: 'failed', reason: 'attestation-denied' });

        expect(mockAttest.generateKey).not.toHaveBeenCalled();
        expect(dump()[KEY_SLOT]).toBe('key-1');
    });

    it('a 403 refusal severs nothing and does not retry', async () => {
        await seed({ [KEY_SLOT]: 'key-1', [DEVICE_ID_STORE_KEY]: 'device-1' });
        answerInOrder(SIGN_IN('ios'), () => rejection(403, 'DEVICE_ATTESTATION_FAILED'));

        expect(await resume()).toEqual({ status: 'failed', reason: 'attestation-denied' });

        expect(countTo('/device/sign-in/ios')).toBe(1);
        expect(dump()[KEY_SLOT]).toBe('key-1');
        expect(dump()[DEVICE_ID_STORE_KEY]).toBe('device-1');
    });

    it('reports a mint to its caller', async () => {
        await seed({ [KEY_SLOT]: 'key-1' });
        answerInOrder(SIGN_IN('ios'), () =>
            HttpResponse.json({ user: { id: OTHER }, trialAvailable: false, minted: true }),
        );

        expect(await resume()).toMatchObject({ status: 'success', userId: OTHER, minted: true });
    });
});

// A reinstall keeps the account: the install boundary kept the old session's token, and the first
// sign-in binds this install's new key to that account before signing in.
describe('after a reinstall (the kept session)', () => {
    const SLOT = `${SLUG}_previous_session`;
    const COOKIE = 'better-auth.session_token=tok-secret.sig';
    const KEPT = JSON.stringify({ cookie: COOKIE });
    const slot = () => JSON.parse(dump()[SLOT]);
    const CONVERT = '*/api/auth/device/convert';
    const bound = () => HttpResponse.json({ status: 'bound', supportId: null });
    const order = () => sent.map((s) => s.path).filter((p) => p !== '/device/nonce');

    let convertHeaders: Headers[] = [];
    function onConvert(answer: () => Response = bound) {
        server.use(
            http.post(CONVERT, ({ request }) => {
                convertHeaders.push(request.headers);
                return answer();
            }),
        );
    }

    beforeEach(async () => {
        convertHeaders = [];
        await seed({ [SLOT]: KEPT });
    });

    it('binds the new key with the kept cookie, then signs in, then deletes the slot', async () => {
        let slotAtSignIn: string | undefined;
        onConvert();
        server.use(http.post(SIGN_IN('ios'), () => void (slotAtSignIn = dump()[SLOT])));

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: ME, minted: false });
        expect(order()).toEqual(['/device/attest/ios', '/device/convert', '/device/sign-in/ios']);
        const [body] = await bodiesTo('/device/convert');
        expect(body).toMatchObject({ platform: 'ios', bindOnly: true, keyId: 'key-1' });
        expect(convertHeaders[0].get('cookie')).toBe(COOKIE);
        expect(convertHeaders[0].get('expo-origin')).toBe('exampleapp://');
        expect(slotAtSignIn).toBe(KEPT);
        expect(dump()[SLOT]).toBeUndefined();
    });

    it.each([
        [401, 'UNAUTHORIZED'],
        [404, 'USER_NOT_FOUND'],
        [403, 'TEST_ACCOUNT_NOT_CONVERTIBLE'],
    ])('a %i %s from convert signs in as today and deletes the slot', async (status, code) => {
        onConvert(() => rejection(status, code));
        server.use(
            http.post(SIGN_IN('ios'), () => HttpResponse.json({ user: { id: OTHER }, minted: true })),
        );

        const result = await signInWithDevice();

        expect(result).toMatchObject({ status: 'success', userId: OTHER, minted: true });
        expect(dump()[SLOT]).toBeUndefined();
    });

    it.each([
        [404, () => HttpResponse.text('<html>not found</html>', { status: 404 })],
        [401, () => HttpResponse.text('<html>sign in</html>', { status: 401 })],
        [404, () => rejection(404, 'NOT_FOUND')],
        [401, () => rejection(401, 'SOMETHING_ELSE')],
    ])('a %i without the route\'s own code is counted, not taken as a refusal', async (_status, answer) => {
        onConvert(answer);

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(slot()).toMatchObject({ cookie: COOKIE, failures: 1 });
    });

    it.each([
        ['nonce', 401],
        ['nonce', 404],
        ['attest/ios', 400],
        ['attest/ios', 401],
    ])('a %s %i during the bind is not an answer about the session', async (route, status) => {
        onConvert();
        server.use(http.post(`*/api/auth/device/${route}`, () => rejection(status, 'REFUSED')));

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(dump()[SLOT]).toBe(KEPT);
    });

    it.each([
        [400, 'DEVICE_ATTESTATION_FAILED'],
        [403, 'INVALID_ORIGIN'],
        [409, 'CONFLICT'],
        [500, 'BOOM'],
    ])('a %i %s from convert never signs in at once, and is counted', async (status, code) => {
        onConvert(() => rejection(status, code));

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(slot()).toEqual({ cookie: COOKIE, failures: 1, firstAt: expect.any(Number) });
    });

    describe('a convert that keeps failing', () => {
        const HOUR = 3_600_000;
        let now = 0;
        beforeEach(() => {
            now = 1_800_000_000_000;
            jest.spyOn(Date, 'now').mockImplementation(() => now);
            onConvert(() => rejection(500, 'BOOM'));
        });
        afterEach(() => jest.mocked(Date.now).mockRestore());

        it('signs in as today after 3 failures AND an hour, and only then drops the slot', async () => {
            for (let i = 0; i < 3; i++) await signInWithDevice();
            expect(countTo('/device/sign-in/ios')).toBe(0);
            expect(slot()).toMatchObject({ failures: 3, firstAt: now });

            now += HOUR;
            answerInOrder(SIGN_IN('ios'), () => HttpResponse.error());
            await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });
            expect(slot()).toMatchObject({ failures: 4 });

            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });
            expect(dump()[SLOT]).toBeUndefined();
        });

        it('an hour alone is not enough', async () => {
            await signInWithDevice();
            now += 5 * HOUR;

            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });

            expect(countTo('/device/sign-in/ios')).toBe(0);
        });

        it('a clock moved backwards restarts the hour, it does not stretch it', async () => {
            await seed({ [SLOT]: JSON.stringify({ cookie: COOKIE, failures: 5, firstAt: now + 8760 * HOUR }) });

            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'failed' });
            now += HOUR;

            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });
        });

        it.each([
            ['offline', () => HttpResponse.error()],
            ['429', () => rejection(429, 'TOO_MANY_REQUESTS')],
            ['503', () => rejection(503, 'DEVICE_ATTESTATION_UNAVAILABLE')],
            ['a portal page', () => HttpResponse.text('<html>portal</html>')],
        ])('%s is never counted', async (_name, answer) => {
            onConvert(answer as () => Response);

            await signInWithDevice();

            expect(dump()[SLOT]).toBe(KEPT);
        });
    });

    it.each(['', 'not json', '{}', '{"cookie":""}'])('drops a corrupt slot (%j) and signs in', async (value) => {
        await seed({ [SLOT]: value });

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });

        expect(countTo('/device/convert')).toBe(0);
        expect(dump()[SLOT]).toBeUndefined();
    });

    it.each([
        ['offline', () => HttpResponse.error(), 'network'],
        ['429', () => rejection(429, 'TOO_MANY_REQUESTS'), 'unknown'],
        ['500', () => rejection(500, 'BOOM'), 'unknown'],
        ['503', () => rejection(503, 'DEVICE_ATTESTATION_UNAVAILABLE'), 'attestation-unavailable'],
        ['a 200 that is not the route', () => HttpResponse.text('<html>portal</html>'), 'unknown'],
    ])('%s keeps the slot and never signs in; the next tap finishes', async (_name, answer, reason) => {
        onConvert(answer as () => Response);

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(slot().cookie).toBe(COOKIE);
        expect(JSON.stringify([log.warn.mock.calls, log.captureException.mock.calls, log.captureMessage.mock.calls])).not.toContain('tok-secret');

        onConvert();
        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success', userId: ME });
        expect(countTo('/device/convert')).toBe(2);
        expect(dump()[SLOT]).toBeUndefined();
    });

    it('an attestation fault keeps the slot and never signs in', async () => {
        mockAttest.generateAssertion.mockRejectedValue(
            Object.assign(new Error('unavailable'), { code: 'ERR_ATTEST_SERVER_UNAVAILABLE' }),
        );

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'attestation-unavailable' });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(dump()[SLOT]).toBe(KEPT);
    });

    it('a sign-in that fails after the bind keeps the slot; the next tap finishes', async () => {
        onConvert();
        answerInOrder(SIGN_IN('ios'), () => HttpResponse.error());

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });
        expect(dump()[SLOT]).toBe(KEPT);

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success', userId: ME });
        expect(countTo('/device/convert')).toBe(2);
        expect(dump()[SLOT]).toBeUndefined();
    });

    it('the refusal recovery does not drop the slot: it binds the fresh key again', async () => {
        await seed({ [KEY_SLOT]: 'dead-key' });
        onConvert();
        answerInOrder(SIGN_IN('ios'), () => rejection(403, 'ACCOUNT_DELETED'), () => HttpResponse.error());

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'network' });

        expect(countTo('/device/convert')).toBe(2);
        expect(dump()[SLOT]).toBe(KEPT);
    });

    it('the mock refuses what the real route refuses', async () => {
        const post = async (headers: Record<string, string>, body: object) =>
            (await fetch('http://localhost/api/auth/device/convert', { method: 'POST', headers, body: JSON.stringify(body) })).status;
        await signInFixtureAccount();
        const cookie = authClient.getCookie();
        const origin = { cookie, 'expo-origin': 'exampleapp://' };
        const body = { platform: 'ios', bindOnly: true, keyId: 'k', assertion: 'a', nonce: 'n' };

        expect(await post(origin, body)).toBe(200);
        expect(await post({ cookie }, body)).toBe(403);
        expect(await post({ cookie, 'expo-origin': 'evil://' }, body)).toBe(403);
        expect(await post(origin, { ...body, bindOnly: undefined })).toBe(400);
        expect(await post(origin, { ...body, assertion: undefined })).toBe(400);
    });

    it('an unreadable slot fails retryable and never signs in', async () => {
        failSecureStore(SLOT, 'get');

        await expect(signInWithDevice()).resolves.toEqual({ status: 'failed', reason: 'unknown' });

        expect(countTo('/device/sign-in/ios')).toBe(0);
        expect(countTo('/device/attest/ios')).toBe(0);
    });

    it('is ignored by a resume-only sign-in', async () => {
        await seed({ [KEY_SLOT]: 'stored-key' });

        await signInWithDevice({ resumeOnly: true });

        expect(countTo('/device/convert')).toBe(0);
        expect(dump()[SLOT]).toBe(KEPT);
    });

    it.each(['EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN', 'EXPO_PUBLIC_TEST_ACCOUNT_TOKEN'])(
        'is ignored by the dev-build path of %s',
        async (name) => {
            process.env[name] = 'dev-token';

            await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });
            delete process.env[name];

            expect(countTo('/device/convert')).toBe(0);
            expect(dump()[SLOT]).toBe(KEPT);
        },
    );

    it('is ignored on Android', async () => {
        (Platform as { OS: string }).OS = 'android';

        await expect(signInWithDevice()).resolves.toMatchObject({ status: 'success' });

        expect(countTo('/device/convert')).toBe(0);
        expect(dump()[SLOT]).toBe(KEPT);
    });

    it('account deletion clears it', async () => {
        await clearDeviceAuthCredentials();

        expect(dump()[SLOT]).toBeUndefined();
    });
});
