// getJwtToken through the real better-auth client against the mock auth backend: how long the
// gateway's token is used, when it is renewed, whose it is, and every failure of the calls behind it.
import { clearAuthStorage, dropRefusedJwt, getJwtToken, invalidateJwtCache, restoreSession, snapshotSession } from '@/lib/auth-client';
import * as intercom from '@/lib/intercom';
import { noteBillingTier, resetPlanRiseForTests } from '@/lib/subscription/plan-rise';
import {
    advanceUntil,
    advanceUntilDone,
    HttpResponse,
    http,
    secureStoreDump,
    server,
    signInFixtureAccount,
    useFakeClock,
} from '@/test/helpers';
import { gate, hits, mintJwt, recordAuth, resetAuthModuleState, serveTokens, settle, spyLogger } from './kit';

beforeEach(() => {
    resetAuthModuleState();
    resetPlanRiseForTests();
});

const JWT_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const fakeClock = useFakeClock;
const MIN = 60_000;
const HOUR = 60 * MIN;
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** Signed in on a fake clock, with every token named by the order it was asked for: t0, t1, ... */
async function signedIn(mint: (nth: number) => ReturnType<Parameters<typeof serveTokens>[0]> = (n) => mintJwt({ id: `t${n}` })) {
    await signInFixtureAccount();
    fakeClock(Date.now());
    serveTokens(mint);
    return recordAuth();
}

const idOf = (token: string | null): string | null =>
    token && JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).jti;
const tokenId = async () => idOf(await getJwtToken());

// First in the file: the auth client keeps its session state for the whole file, so the
// signed-out case must run before any test signs in.
it('returns null without a session, and asks the server nothing', async () => {
    const seen = recordAuth();
    expect(await getJwtToken()).toBeNull();
    expect(seen).toEqual([]);
});

it('returns the token after sign-in', async () => {
    await signInFixtureAccount();
    expect(await getJwtToken()).toMatch(JWT_SHAPE);
});

describe('how long it is used', () => {
    it('one token call and one session call for 50 minutes', async () => {
        const seen = await signedIn();
        for (let minute = 0; minute < 50; minute += 1) {
            expect(await tokenId()).toBe('t0');
            await pass(MIN);
        }
        expect(hits(seen, '/token')).toBe(1);
        expect(hits(seen, '/get-session')).toBe(1);
    });

    it('from 10 minutes before the end, callers keep the old token while one renewal runs behind', async () => {
        const seen = await signedIn();
        await tokenId();
        await pass(50 * MIN);

        expect(await Promise.all([tokenId(), tokenId(), tokenId()])).toEqual(['t0', 't0', 't0']);
        await settle();
        expect(await tokenId()).toBe('t1');
        expect(hits(seen, '/token')).toBe(2);
        // The call that extends the sign-in goes with every renewal.
        expect(hits(seen, '/get-session')).toBe(2);
    });

    it('reads the life from the token, whatever the server chose', async () => {
        const seen = await signedIn((n) => mintJwt({ id: `t${n}`, lifeMs: 30 * MIN }));
        await tokenId();
        await pass(19 * MIN);
        await tokenId();
        await settle();
        expect(hits(seen, '/token')).toBe(1);
        await pass(2 * MIN);
        await tokenId();
        await settle();
        expect(hits(seen, '/token')).toBe(2);
    });

    it('a token shorter than the 10 minutes is not renewed on every call', async () => {
        const seen = await signedIn((n) => mintJwt({ id: `t${n}`, lifeMs: 5 * MIN }));
        for (let i = 0; i < 20; i += 1) {
            await tokenId();
            await settle(5);
            await pass(5_000);
        }
        expect(hits(seen, '/token')).toBe(1);
    });

    it('a token good for a week still leads to a session call the same day', async () => {
        const seen = await signedIn((n) => mintJwt({ id: `t${n}`, lifeMs: 7 * 24 * HOUR }));
        await tokenId();
        await pass(12 * HOUR);
        await tokenId();
        await settle();
        expect(hits(seen, '/get-session')).toBe(2);
    });

    it.each([
        ['no plan in it (the server could not read billing)', { tier: null }],
        ['no times in it', { lifeMs: null }],
    ])('a token with %s is good for 30 seconds only', async (_, claims) => {
        const seen = await signedIn((n) => mintJwt({ id: `t${n}`, ...claims }));
        await tokenId();
        await pass(30_000);
        expect(await tokenId()).toBe('t1');
        expect(hits(seen, '/token')).toBe(2);
    });

    it('a decoder that wants padded base64 reads the life of a token of any length', async () => {
        const real = globalThis.atob;
        const strict = jest.spyOn(globalThis, 'atob').mockImplementation((text) => {
            if (text.length % 4 || /[-_]/.test(text)) throw new Error('not base64');
            return real(text);
        });
        try {
            const seen = await signedIn((n) => mintJwt({ id: 'x'.repeat(n + 1) }));
            for (let length = 1; length <= 3; length += 1) {
                await tokenId();
                await pass(MIN);
                expect(await tokenId()).toBe('x'.repeat(length));
                expect(hits(seen, '/token')).toBe(length);
                invalidateJwtCache();
            }
        } finally {
            strict.mockRestore();
        }
    });

    it('an unreadable token is still handed out, for 30 seconds', async () => {
        const seen = await signedIn(() => 'opaque');
        expect(await getJwtToken()).toBe('opaque');
        expect(await getJwtToken()).toBe('opaque');
        await pass(30_000);
        await getJwtToken();
        expect(hits(seen, '/token')).toBe(2);
    });

    it('the app asleep past the end: the old token is not used, the caller gets a new one', async () => {
        await signedIn();
        await tokenId();
        jest.setSystemTime(Date.now() + 5 * HOUR);
        expect(await tokenId()).toBe('t1');
    });

    it('is never written to storage', async () => {
        await signInFixtureAccount();
        const token = await getJwtToken();
        await settle();
        expect(JSON.stringify(secureStoreDump())).not.toContain(token!.split('.')[1]);
    });
});

describe("the phone's clock", () => {
    it.each([['ahead', 5 * HOUR], ['behind', -5 * HOUR]])('five hours %s of the server: still one call for 50 minutes', async (_, off) => {
        const seen = await signedIn((n) => mintJwt({ id: `t${n}`, serverNow: Date.now() - off }));
        await tokenId();
        await pass(49 * MIN);
        expect(await tokenId()).toBe('t0');
        expect(hits(seen, '/token')).toBe(1);
        await pass(11 * MIN);
        expect(await tokenId()).toBe('t1');
    });

    it.each([['forward', 5 * HOUR], ['back', -5 * HOUR]])('set %s while a token is kept: a new one, then calm', async (_, jump) => {
        const seen = await signedIn();
        await tokenId();
        jest.setSystemTime(Date.now() + jump);
        expect(await tokenId()).toBe('t1');
        await pass(20 * MIN);
        expect(await tokenId()).toBe('t1');
        expect(hits(seen, '/token')).toBe(2);
    });
});

it('callers that ask at the same time share one token call and one session call', async () => {
    const seen = await signedIn();
    expect(await Promise.all([tokenId(), tokenId(), tokenId()])).toEqual(['t0', 't0', 't0']);
    expect(hits(seen, '/token')).toBe(1);
    expect(hits(seen, '/get-session')).toBe(1);
});

describe('the calls themselves', () => {
    it('the token does not wait for the session call, and leaves extending the sign-in to it', async () => {
        await signedIn();
        const urls: URL[] = [];
        const held = gate<void>();
        server.use(
            http.get('*/api/auth/get-session', async () => {
                await held.reply;
                return HttpResponse.json(null);
            }),
        );
        const listener = ({ request }: { request: Request }) => void urls.push(new URL(request.url));
        server.events.on('request:start', listener);
        expect(await tokenId()).toBe('t0');
        server.events.removeListener('request:start', listener);
        held.open();
        await settle();
        expect(urls.map((u) => u.pathname)).toEqual(['/api/auth/token', '/api/auth/get-session']);
        // Without it the server extends the session on the token call and never re-dates the phone's cookie.
        expect(urls[0].searchParams.get('disableRefresh')).toBe('true');
        expect(urls[1].search).toBe('');
    });

    it('a failing session call costs the caller nothing', async () => {
        await signedIn();
        server.use(http.get('*/api/auth/get-session', () => HttpResponse.error()));
        const logs = spyLogger();
        expect(await tokenId()).toBe('t0');
        await settle();
        expect(logs.capture).not.toHaveBeenCalled();
    });
});

describe('the token call fails', () => {
    const down = [
        ['a 500', () => HttpResponse.json({ code: 'BAD' }, { status: 500 })],
        ['a 401', () => HttpResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 })],
        ['no connection', () => HttpResponse.error()],
    ] as const;

    it.each(down)('%s while the old token is good: it stays in use, asked again at most every 30 s', async (_, reply) => {
        spyLogger();
        const seen = await signedIn((n) => (n === 0 ? mintJwt({ id: 't0' }) : reply()));
        await tokenId();
        await pass(50 * MIN);
        for (let i = 0; i < 12; i += 1) {
            expect(await tokenId()).toBe('t0');
            await settle(20);
            await pass(5_000);
        }
        expect(hits(seen, '/token')).toBe(3);
    });

    it.each(down)('%s once the old token is over: null, and the next call asks again', async (_, reply) => {
        spyLogger();
        let ok = false;
        await signedIn((n) => (n === 0 || ok ? mintJwt({ id: `t${n}` }) : reply()));
        await tokenId();
        await pass(HOUR);
        expect(await tokenId()).toBeNull();
        ok = true;
        expect(await tokenId()).toBe('t2');
    });

    it('a hanging call: the old token stays in use, and after its end the caller waits 30 s at most', async () => {
        const logs = spyLogger();
        await signedIn((n) => (n === 0 ? mintJwt({ id: 't0' }) : new Promise<Response>(() => {})));
        await tokenId();
        await pass(50 * MIN);
        expect(await tokenId()).toBe('t0');
        await pass(5 * MIN);
        expect(await tokenId()).toBe('t0');
        await pass(5 * MIN);
        const from = Date.now();
        expect(await advanceUntilDone(getJwtToken())).toBeNull();
        expect(Date.now() - from).toBeLessThanOrEqual(31_000);
        expect(logs.capture).toHaveBeenCalled();
    });

    it('an error reply is not reported, a transport failure is, once', async () => {
        const logs = spyLogger();
        await signedIn((n) => (n === 0 ? HttpResponse.json({ code: 'BAD' }, { status: 500 }) : HttpResponse.error()));
        expect(await getJwtToken()).toBeNull();
        expect(logs.capture).not.toHaveBeenCalled();
        expect(await getJwtToken()).toBeNull();
        expect(logs.capture).toHaveBeenCalledTimes(1);
        expect(logs.capture).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({ tags: { service: 'auth-client', method: 'getJwtToken' } }),
        );
    });

    it('returns null when /token answers 200 without a token', async () => {
        await signedIn(() => HttpResponse.json({}));
        expect(await getJwtToken()).toBeNull();
    });
});

describe('the plan changes', () => {
    it('a dropped token is not brought back by a call that was already on its way', async () => {
        const old = gate<string>();
        await signedIn((n) => (n === 0 ? old.reply : mintJwt({ id: `t${n}`, tier: 'individual' })));
        const waiting = getJwtToken();
        await settle();
        invalidateJwtCache();
        expect(await tokenId()).toBe('t1');
        old.open(mintJwt({ id: 't0' }));
        await waiting;
        expect(await tokenId()).toBe('t1');
    });

    it.each([
        ['ended', 'individual', 'none'],
        ['is higher on the first read of this launch', 'starter', 'professional'],
    ])('a plan that %s: the next call gets a token for it', async (_, held, now) => {
        await signedIn((n) => mintJwt({ id: `t${n}`, tier: n === 0 ? held : now }));
        await tokenId();
        noteBillingTier(now);
        expect(await tokenId()).toBe('t1');
        noteBillingTier(now);
        expect(await tokenId()).toBe('t1');
    });

    it('the same plan read again leaves the token alone', async () => {
        const seen = await signedIn();
        await tokenId();
        noteBillingTier('starter');
        noteBillingTier('starter');
        await tokenId();
        expect(hits(seen, '/token')).toBe(1);
    });

    it('a renewal refused for want of a plan ends the old token too', async () => {
        await signedIn((n) => (n === 0 ? mintJwt({ id: 't0' }) : HttpResponse.json({ code: 'SUBSCRIPTION_REQUIRED' }, { status: 403 })));
        await tokenId();
        await pass(50 * MIN);
        await tokenId();
        await settle();
        expect(await getJwtToken()).toBeNull();
    });
});

describe('the gateway refuses the token', () => {
    it('however many calls are refused, and however late, they share one renewal', async () => {
        const seen = await signedIn();
        await tokenId();
        await pass(10 * MIN);
        const retry = async () => {
            dropRefusedJwt();
            return tokenId();
        };
        expect(await Promise.all([retry(), retry(), retry()])).toEqual(['t1', 't1', 't1']);
        expect(await retry()).toBe('t1');
        expect(hits(seen, '/token')).toBe(2);
    });

    it('a gateway that refuses every token gets one new one per 30 s, not a loop', async () => {
        const seen = await signedIn();
        await tokenId();
        for (let i = 0; i < 60; i += 1) {
            dropRefusedJwt();
            await tokenId();
            await pass(1_000);
        }
        expect(hits(seen, '/token')).toBeLessThanOrEqual(3);
    });
});

describe('the account changes', () => {
    /** Account A's renewal is out when `change` runs; its reply lands after. */
    async function renewalAcross(change: () => Promise<unknown>) {
        const a = gate<string>();
        await signedIn((n) => (n === 0 ? mintJwt({ id: 'A' }) : n === 1 ? a.reply : mintJwt({ id: 'B' })));
        expect(await tokenId()).toBe('A');
        await pass(HOUR);
        const waiting = tokenId();
        await settle();
        await advanceUntilDone(change());
        a.open(mintJwt({ id: 'A2' }));
        expect(await waiting).toBeNull();
        await settle();
    }

    it('another account signs in over this one: the kept token is gone at once', async () => {
        await signedIn((n) => mintJwt({ id: n === 0 ? 'A' : 'B' }));
        expect(await tokenId()).toBe('A');
        await signInFixtureAccount();
        expect(await tokenId()).toBe('B');
    });

    it('... also with a renewal for the old account on its way', async () => {
        const logs = spyLogger();
        await renewalAcross(signInFixtureAccount);
        expect(await tokenId()).toBe('B');
        expect(logs.capture).not.toHaveBeenCalled();
    });

    it('sign-out (and account deletion, which ends in it): no token, also with a renewal on its way', async () => {
        await renewalAcross(clearAuthStorage);
        expect(await getJwtToken()).toBeNull();
        await signInFixtureAccount();
        expect(await tokenId()).toBe('B');
    });

    it('a token asked for in the middle of a sign-out does not outlive it', async () => {
        const seen = await signedIn();
        // The support SDK's logout runs while the session cookie is still stored.
        const support = jest.spyOn(intercom, 'logoutIntercom').mockImplementation(async () => {
            expect(await tokenId()).toBe('t0');
        });
        await advanceUntilDone(clearAuthStorage());
        support.mockRestore();
        expect(hits(seen, '/token')).toBe(1);
        expect(await getJwtToken()).toBeNull();
    });

    it('a silent resume that is put back: neither the token before it nor the other account’s is used', async () => {
        await signedIn((n) => mintJwt({ id: `t${n}` }));
        await tokenId();
        const jar = await snapshotSession();
        await signInFixtureAccount();
        expect(await tokenId()).toBe('t1');
        await restoreSession(jar);
        expect(await tokenId()).toBe('t2');
    });
});

it('the background renewal is the only one while it runs', async () => {
    const held = gate<string>();
    const seen = await signedIn((n) => (n === 0 ? mintJwt({ id: 't0' }) : held.reply));
    await tokenId();
    await pass(50 * MIN);
    await tokenId();
    await advanceUntil(() => hits(seen, '/token') === 2);
    // Its caller past the end joins it.
    jest.setSystemTime(Date.now() + 10 * MIN);
    const late = tokenId();
    held.open(mintJwt({ id: 't1' }));
    expect(await late).toBe('t1');
    expect(hits(seen, '/token')).toBe(2);
});
