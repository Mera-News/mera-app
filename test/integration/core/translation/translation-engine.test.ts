// The translation engine's waste rules, driven through the real service and queue against the fake
// native module (expo-translate-text, mocked by the integration setup): a late answer is kept, a
// timeout is not retried, a backgrounded app asks nothing, and a screenful goes as one call.
const mockOnTranslateTask: jest.Mock = jest.requireMock('expo-translate-text').onTranslateTask;

// A device that can translate, until a test says otherwise (the permanent-block case). An ES-module
// mock, so the service's namespace import is this same object and sees a write to it.
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
const mockDevice = jest.requireMock('expo-device') as { isDevice: boolean };

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: {
        captureException: jest.fn(),
        captureMessage: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
        info: jest.fn(),
    },
}));

import {
    getTranslationFailure,
    isTranslationVerified,
    noteLaunchVerifyFailed,
    retainTranslationInterest,
    useTextTranslationFailed,
    getRetryDueAt,
    isTextFailureExhausted,
    TRANSLATION_RETRY_BACKOFF_MS,
    VERIFIED_TRANSLATION_FAILURE_THRESHOLD,
    TRANSLATION_REVERIFY_BACKOFF_MS,
    isTranslationBlocked,
    NATIVE_SETTLE_CEILING_MS,
    probeTranslationLanguage,
    setLateTranslationSink,
    translateTextDetailed,
    __resetTranslationStateForTests,
} from '@/lib/translation-service';
import {
    __setTranslationBatchMaxForTests,
    bumpTranslationEpoch,
    getTranslationEpoch,
    isTranslationQueueActive,
    setAppStateSource,
    TRANSLATION_BATCH_MAX,
    TRANSLATION_BATCH_MAX_CHARS,
    useTranslationQueueActive,
} from '@/lib/translation-queue';
import { act, renderHook } from '@testing-library/react-native';
import { DEVICE_VERIFIED_LANGUAGES_KEY, loadDeviceVerifiedLanguages } from '@/lib/translation-device-verified';
// Required late: loading the store registers its late sink, which a test earlier in this file replaces.
const translationCacheKey = (text: string, source: string | null) =>
    (require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store')).translationCacheKey(text, source);

/** Open the iOS gate for a language the way production does: one successful probe. */
async function openGate(code: string): Promise<void> {
    mockOnTranslateTask.mockResolvedValueOnce({ translatedTexts: 'ok' });
    const p = probeTranslationLanguage(code);
    await jest.runAllTimersAsync();
    await p;
    mockOnTranslateTask.mockReset();
}

/** A native call that settles only when told to. */
function deferredNative() {
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

beforeEach(() => {
    jest.useFakeTimers();
    mockOnTranslateTask.mockReset();
    __resetTranslationStateForTests();
    setLateTranslationSink(null);
});

afterEach(() => {
    setLateTranslationSink(null);
    jest.useRealTimers();
});

describe('a native answer that lands after the JS timeout', () => {
    it('reaches the late sink with its text and language', async () => {
        await openGate('fr');
        const sink = jest.fn();
        setLateTranslationSink(sink);
        const native = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => native.promise);

        // Any retry also hangs, so only the first call can answer late.
        mockOnTranslateTask.mockImplementation(() => new Promise(() => {}));
        const p = translateTextDetailed('Hello world', 'fr');
        await jest.runAllTimersAsync();
        expect(await p).toEqual({ status: 'failed', text: null });
        expect(sink).not.toHaveBeenCalled();

        native.resolve({ translatedTexts: 'Bonjour le monde' });
        await jest.advanceTimersByTimeAsync(0);
        expect(sink).toHaveBeenCalledWith('Hello world', 'fr', 'Bonjour le monde', null);
    });

    it('is cached by the app language store while the reader is still in that language', async () => {
        const { useAppLanguageStore } = require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store');
        await openGate('fr');
        useAppLanguageStore.setState({ appLanguage: 'fr', cache: new Map() });
        const native = deferredNative();
        mockOnTranslateTask.mockImplementation(() => new Promise(() => {}));
        mockOnTranslateTask.mockImplementationOnce(() => native.promise);

        const p = translateTextDetailed('Late title', 'fr');
        await jest.runAllTimersAsync();
        await p;
        native.resolve({ translatedTexts: 'Titre tardif' });
        await jest.advanceTimersByTimeAsync(0);
        expect(useAppLanguageStore.getState().cache.get(translationCacheKey('Late title', null))).toBe('Titre tardif');

        // A switch away means the late text is for a language nobody reads now.
        useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map() });
        const second = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => second.promise);
        const q = translateTextDetailed('Other title', 'fr');
        await jest.runAllTimersAsync();
        await q;
        second.resolve({ translatedTexts: 'Autre titre' });
        await jest.advanceTimersByTimeAsync(0);
        expect(useAppLanguageStore.getState().cache.get(translationCacheKey('Other title', null))).toBeUndefined();
    });
});

describe("'skipped' versus 'failed'", () => {
    it("is 'skipped' when the gate refuses an unverified iOS language, with no native call", async () => {
        const p = translateTextDetailed('Hello', 'de');
        await jest.runAllTimersAsync();
        expect(await p).toEqual({ status: 'skipped', text: null });
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
    });

    it("is 'skipped' while the breaker is open, and 'failed' only after a real native attempt", async () => {
        await openGate('fr');
        mockOnTranslateTask.mockRejectedValue(new Error('nope'));
        const first = translateTextDetailed('A', 'fr');
        await jest.runAllTimersAsync();
        expect(await first).toEqual({ status: 'failed', text: null });

        // A failed probe opens the breaker for the language.
        const probe = probeTranslationLanguage('fr');
        await jest.runAllTimersAsync();
        expect(await probe).toBe('failed');
        expect(isTranslationBlocked('fr')).toBe(true);
        mockOnTranslateTask.mockReset();
        const second = translateTextDetailed('B', 'fr');
        await jest.runAllTimersAsync();
        expect(await second).toEqual({ status: 'skipped', text: null });
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
    });
});

describe('a native call that outlives its 20s timeout', () => {
    it('is not retried, and never counts toward the breaker', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementation(() => new Promise(() => {}));
        // More timeouts than the verified threshold (5).
        for (let i = 0; i < 7; i++) {
            const p = translateTextDetailed(`Slow ${i}`, 'fr');
            await jest.runAllTimersAsync();
            expect(await p).toEqual({ status: 'failed', text: null });
        }
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(7);
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('answers its caller at the timeout but holds the slot until the native call settles', async () => {
        await openGate('fr');
        const slow = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => slow.promise);
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Suivant' }));

        const first = translateTextDetailed('Slow', 'fr');
        const second = translateTextDetailed('Next', 'fr');
        await jest.advanceTimersByTimeAsync(20_100);
        expect(await first).toEqual({ status: 'failed', text: null });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(10_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        slow.resolve({ translatedTexts: 'Lent' });
        await jest.advanceTimersByTimeAsync(0);
        expect(await second).toEqual({ status: 'ok', text: 'Suivant' });
    });

    it('frees the slot at the ceiling when the native call never settles', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementationOnce(() => new Promise(() => {}));
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Suivant' }));

        void translateTextDetailed('Wedged', 'fr');
        const second = translateTextDetailed('Next', 'fr');
        await jest.advanceTimersByTimeAsync(20_000 + NATIVE_SETTLE_CEILING_MS - 100);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(200);
        expect(await second).toEqual({ status: 'ok', text: 'Suivant' });
    });
});

describe('the per-text retry schedule', () => {
    it('allows a failed text again at +30s, +2min, +10min, then never, and an early ask costs nothing', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockRejectedValue(new Error('nope'));
        const ask = async () => {
            const p = translateTextDetailed('Bad', 'fr');
            await jest.advanceTimersByTimeAsync(0);
            return p;
        };
        expect(getRetryDueAt('Bad', 'fr')).toBeNull();
        expect(await ask()).toEqual({ status: 'failed', text: null });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);

        for (const [n, wait] of TRANSLATION_RETRY_BACKOFF_MS.entries()) {
            const due = getRetryDueAt('Bad', 'fr');
            expect(due).toBe(Date.now() + wait);
            // Early: failed at once, no native call, and the due time does not move.
            await jest.advanceTimersByTimeAsync(wait - 1_000);
            expect(await ask()).toEqual({ status: 'failed', text: null });
            expect(mockOnTranslateTask).toHaveBeenCalledTimes(n + 1);
            expect(getRetryDueAt('Bad', 'fr')).toBe(due);
            // Due: one real attempt.
            await jest.advanceTimersByTimeAsync(1_000);
            expect(await ask()).toEqual({ status: 'failed', text: null });
            expect(mockOnTranslateTask).toHaveBeenCalledTimes(n + 2);
        }
        expect(isTextFailureExhausted('Bad', 'fr')).toBe(true);
        expect(getRetryDueAt('Bad', 'fr')).toBeNull();
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(await ask()).toEqual({ status: 'failed', text: null });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(4);

        // Per text: another string still asks the OS.
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Bon' });
        expect(await translateTextDetailed('Good', 'fr')).toEqual({ status: 'ok', text: 'Bon' });
    });

    it('a retry that succeeds clears the schedule', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockRejectedValueOnce(new Error('nope'));
        const p = translateTextDetailed('Flaky', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        await p;
        await jest.advanceTimersByTimeAsync(30_000);
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Instable' });
        const q = translateTextDetailed('Flaky', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        expect(await q).toEqual({ status: 'ok', text: 'Instable' });
        expect(getRetryDueAt('Flaky', 'fr')).toBeNull();
        expect(isTextFailureExhausted('Flaky', 'fr')).toBe(false);
    });
});

describe('the app leaving the foreground', () => {
    type Mode = 'active' | 'inactive' | 'background';
    let emit: (mode: Mode) => void = () => {};
    const fakeAppState = {
        currentState: 'active',
        addEventListener: (_type: 'change', fn: (mode: string) => void) => {
            emit = fn;
            return { remove: () => { emit = () => {}; } };
        },
    };

    beforeEach(() => {
        setAppStateSource(fakeAppState);
    });

    afterEach(() => {
        emit('active');
    });

    it('background drops the queue, leaves the call in flight, and dispatches nothing until active', async () => {
        await openGate('fr');
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Plus tard' }));

        const inFlight = translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        const queued = translateTextDetailed('Queued', 'fr');
        const epochBefore = getTranslationEpoch();

        emit('background');
        expect(await queued).toEqual({ status: 'dropped', text: null });
        head.resolve({ translatedTexts: 'Tête' });
        expect(await inFlight).toEqual({ status: 'ok', text: 'Tête' });

        const asked = translateTextDetailed('Asked while away', 'fr');
        await jest.advanceTimersByTimeAsync(1_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);

        emit('active');
        expect(getTranslationEpoch()).toBe(epochBefore + 1);
        // Stamped before the bump, so it is dropped too: its node re-asks once active.
        expect(await asked).toEqual({ status: 'dropped', text: null });
        const again = translateTextDetailed('Asked while away', 'fr');
        await jest.runAllTimersAsync();
        expect(await again).toEqual({ status: 'ok', text: 'Plus tard' });
    });

    it('inactive holds dispatch but keeps the queue, and bumps nothing', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Gardé' }));
        emit('inactive');
        const held = translateTextDetailed('Held', 'fr');
        await jest.advanceTimersByTimeAsync(1_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
        expect(isTranslationQueueActive()).toBe(false);

        const epochBefore = getTranslationEpoch();
        emit('active');
        await jest.runAllTimersAsync();
        expect(await held).toEqual({ status: 'ok', text: 'Gardé' });
        expect(getTranslationEpoch()).toBe(epochBefore);
    });

    it('never drops the probe, but holds it until active', async () => {
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Hallo' }));
        emit('background');
        const probe = probeTranslationLanguage('de');
        await jest.advanceTimersByTimeAsync(1_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
        emit('active');
        await jest.runAllTimersAsync();
        expect(await probe).toBe('success');
    });

    it("a failure that settles while away is 'dropped' and costs the text and language nothing", async () => {
        await openGate('fr');
        const call = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => call.promise);
        const p = translateTextDetailed('Interrupted', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        emit('background');
        call.reject(new Error('The operation was cancelled.'));
        await jest.advanceTimersByTimeAsync(0);
        expect(await p).toEqual({ status: 'dropped', text: null });

        // A call that spanned a background is dropped even if it fails after the return.
        emit('active');
        const spanning = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => spanning.promise);
        const q = translateTextDetailed('Spanning', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        emit('background');
        emit('active');
        spanning.reject(new Error('The operation was cancelled.'));
        await jest.advanceTimersByTimeAsync(0);
        expect(await q).toEqual({ status: 'dropped', text: null });

        // Neither counted: the budget still allows two real failures for each text.
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Enfin' });
        const r = translateTextDetailed('Interrupted', 'fr');
        await jest.runAllTimersAsync();
        expect(await r).toEqual({ status: 'ok', text: 'Enfin' });
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('useTranslationQueueActive follows the app state', async () => {
        const { result } = await renderHook(() => useTranslationQueueActive());
        expect(result.current).toBe(true);
        await act(() => emit('inactive'));
        expect(result.current).toBe(false);
        await act(() => emit('active'));
        expect(result.current).toBe(true);
    });
});

describe('batching a screenful into one native call', () => {
    /**
     * A fake native module shaped like the real bridges: a string answers a string; a keyed object
     * answers by key, but with its keys written in REVERSE completion order; an array answers in a
     * shuffled order (the Android bridge appends in completion order).
     */
    const fr = (t: string) => `fr:${t}`;
    function nativeLikeTheBridges(args: { input: unknown }): Promise<{ translatedTexts: unknown }> {
        const { input } = args;
        if (typeof input === 'string') return Promise.resolve({ translatedTexts: fr(input) });
        if (Array.isArray(input)) return Promise.resolve({ translatedTexts: [...input].reverse().map(fr) });
        const out: Record<string, string> = {};
        for (const key of Object.keys(input as object).reverse()) out[key] = fr((input as Record<string, string>)[key]);
        return Promise.resolve({ translatedTexts: out });
    }

    /** Hold the one slot so everything asked next is still queued when it frees. */
    async function holdSlot(): Promise<() => void> {
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        void translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        return () => head.resolve({ translatedTexts: 'tête' });
    }

    const batchCalls = () => mockOnTranslateTask.mock.calls.filter(([a]) => typeof a.input !== 'string');
    const singleCalls = () => mockOnTranslateTask.mock.calls.filter(([a]) => typeof a.input === 'string');

    beforeEach(async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementation(nativeLikeTheBridges);
    });

    afterEach(() => {
        __setTranslationBatchMaxForTests(TRANSLATION_BATCH_MAX);
    });

    it('sends 8 queued texts as ONE keyed call, in priority order, and gives each its own answer', async () => {
        const release = await holdSlot();
        const texts = Array.from({ length: 8 }, (_, i) => `Title ${i}`);
        // Asked bottom first: priority, not arrival, orders the batch.
        const results = texts.map((t, i) => translateTextDetailed(t, 'fr', { priority: 800 - i * 100 }));
        release();
        await jest.runAllTimersAsync();

        expect(batchCalls()).toHaveLength(1);
        const input = batchCalls()[0][0].input as Record<string, string>;
        expect(Array.isArray(input)).toBe(false);
        expect(Object.keys(input)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
        expect(input['0']).toBe('Title 7');
        for (let i = 0; i < 8; i++) {
            expect(await results[i]).toEqual({ status: 'ok', text: fr(texts[i]) });
        }
    });

    it('a failed batch sends each text alone, and only the bad text fails', async () => {
        mockOnTranslateTask.mockImplementation((args: { input: unknown }) => {
            if (typeof args.input !== 'string') return Promise.reject(new Error('Unable to Translate'));
            if (args.input === 'Bad') return Promise.reject(new Error('Unable to Translate'));
            return nativeLikeTheBridges(args);
        });
        const release = await holdSlot();
        const texts = ['A', 'B', 'Bad', 'C'];
        const results = texts.map((t) => translateTextDetailed(t, 'fr'));
        release();
        await jest.runAllTimersAsync();

        expect(await results[0]).toEqual({ status: 'ok', text: 'fr:A' });
        expect(await results[2]).toEqual({ status: 'failed', text: null });
        expect(await results[3]).toEqual({ status: 'ok', text: 'fr:C' });
        expect(batchCalls()).toHaveLength(1);
        expect(isTranslationBlocked('fr')).toBe(false);

        // A text that failed in a batch is never batched again.
        mockOnTranslateTask.mockClear();
        const release2 = await holdSlot();
        const again = [translateTextDetailed('Bad', 'fr'), translateTextDetailed('D', 'fr'), translateTextDetailed('E', 'fr')];
        release2();
        await jest.runAllTimersAsync();
        await Promise.all(again);
        expect(singleCalls().map(([a]) => a.input)).toContain('Bad');
        expect(batchCalls().map(([a]) => Object.values(a.input))).toEqual([['D', 'E']]);
    });

    it('a missing key sends just that text again alone', async () => {
        mockOnTranslateTask.mockImplementation((args: { input: unknown }) => {
            if (typeof args.input === 'string') return nativeLikeTheBridges(args);
            return Promise.resolve({ translatedTexts: { 0: 'fr:A' } });
        });
        const release = await holdSlot();
        const results = [translateTextDetailed('A', 'fr'), translateTextDetailed('B', 'fr')];
        release();
        await jest.runAllTimersAsync();
        expect(await results[0]).toEqual({ status: 'ok', text: 'fr:A' });
        expect(await results[1]).toEqual({ status: 'ok', text: 'fr:B' });
        expect(singleCalls().map(([a]) => a.input)).toEqual(['Head', 'B']);
    });

    it('a batch that times out fails without a retry, keeps the breaker closed, and every late answer lands', async () => {
        const sink = jest.fn();
        setLateTranslationSink(sink);
        const slow = deferredNative();
        mockOnTranslateTask.mockImplementation((args: { input: unknown }) =>
            typeof args.input === 'string' ? nativeLikeTheBridges(args) : slow.promise);
        const release = await holdSlot();
        const texts = Array.from({ length: 8 }, (_, i) => `Slow ${i}`);
        const results = texts.map((t) => translateTextDetailed(t, 'fr'));
        release();
        await jest.advanceTimersByTimeAsync(20_100);
        for (const r of results) expect(await r).toEqual({ status: 'failed', text: null });
        expect(batchCalls()).toHaveLength(1);
        expect(isTranslationBlocked('fr')).toBe(false);

        const answers: Record<string, string> = {};
        for (let i = 7; i >= 0; i--) answers[String(i)] = `fr:Slow ${i}`;
        slow.resolve({ translatedTexts: answers });
        await jest.advanceTimersByTimeAsync(0);
        for (const t of texts) expect(sink).toHaveBeenCalledWith(t, 'fr', `fr:${t}`, null);
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('caps a batch at TRANSLATION_BATCH_MAX_CHARS', async () => {
        const release = await holdSlot();
        const long = (c: string) => c.repeat(700);
        void translateTextDetailed(long('a'), 'fr');
        void translateTextDetailed(long('b'), 'fr');
        void translateTextDetailed(long('c'), 'fr');
        release();
        await jest.runAllTimersAsync();
        // 700 + 700 fits under 1500; the third would not, so it goes next, alone.
        expect(batchCalls()).toHaveLength(1);
        expect(Object.keys(batchCalls()[0][0].input)).toHaveLength(2);
        expect(singleCalls().map(([a]) => a.input)).toEqual(['Head', long('c')]);
        expect(TRANSLATION_BATCH_MAX_CHARS).toBe(1500);
    });

    it('the same text asked twice joins one call', async () => {
        const release = await holdSlot();
        const first = translateTextDetailed('Twice', 'fr');
        const second = translateTextDetailed('Twice', 'fr');
        void translateTextDetailed('Other', 'fr');
        release();
        await jest.runAllTimersAsync();
        expect(await first).toEqual({ status: 'ok', text: 'fr:Twice' });
        expect(await second).toEqual({ status: 'ok', text: 'fr:Twice' });
        expect(Object.values(batchCalls()[0][0].input)).toEqual(['Twice', 'Other']);
    });

    it('never batches the probe', async () => {
        const release = await holdSlot();
        mockOnTranslateTask.mockImplementation(nativeLikeTheBridges);
        const probe = probeTranslationLanguage('fr');
        const a = translateTextDetailed('A', 'fr');
        const b = translateTextDetailed('B', 'fr');
        release();
        await jest.runAllTimersAsync();
        expect(await probe).toBe('success');
        await Promise.all([a, b]);
        expect(singleCalls().map(([x]) => x.input)).toEqual(['Head', 'Hello']);
        expect(batchCalls().map(([x]) => Object.values(x.input))).toEqual([['A', 'B']]);
    });

    it('TRANSLATION_BATCH_MAX = 1 turns batching fully off', async () => {
        __setTranslationBatchMaxForTests(1);
        const release = await holdSlot();
        const results = ['A', 'B', 'C'].map((t) => translateTextDetailed(t, 'fr'));
        release();
        await jest.runAllTimersAsync();
        expect(batchCalls()).toHaveLength(0);
        expect(singleCalls().map(([a]) => a.input)).toEqual(['Head', 'A', 'B', 'C']);
        expect(await results[1]).toEqual({ status: 'ok', text: 'fr:B' });
    });
});

// The invariant the reverted visible-first rewrite broke on device: whatever the reader does, every
// node on screen ends translated. Nodes follow the render-surface contract: show the cache if it has
// the text, else ask; re-ask a 'dropped' text (or a first 'failed' one) only while the app is active,
// the node's screen is on top and its page is the visible one.
describe('every visible node ends translated', () => {
    it('after swipes, a background, a route push and pop', async () => {
        await openGate('fr');
        let emit: (mode: string) => void = () => {};
        setAppStateSource({
            currentState: 'active',
            addEventListener: (_t, fn) => {
                emit = fn;
                return { remove: () => { emit = () => {}; } };
            },
        });
        const cache = new Map<string, string>();
        setLateTranslationSink((text, _lang, translated) => cache.set(text, translated));

        // A native module that answers keyed batches out of order and is slow on every 7th call.
        let calls = 0;
        mockOnTranslateTask.mockImplementation(({ input }: { input: unknown }) => {
            calls += 1;
            const answer = typeof input === 'string'
                ? `fr:${input}`
                : Object.fromEntries(Object.entries(input as Record<string, string>).reverse().map(([k, v]) => [k, `fr:${v}`]));
            // Every third batch fails outright, so its texts must go again alone.
            if (typeof input !== 'string' && calls % 3 === 0) return Promise.reject(new Error('Unable to Translate'));
            const delay = calls % 7 === 0 ? 25_000 : 300;
            return new Promise((r) => setTimeout(() => r({ translatedTexts: answer }), delay));
        });

        type Screen = 'tabs' | 'detail';
        const ui = { top: 'tabs' as Screen, page: 'feed' };
        const nodes = [
            ...Array.from({ length: 12 }, (_, i) => ({ text: `Feed ${i}`, screen: 'tabs' as Screen, page: 'feed' })),
            ...Array.from({ length: 6 }, (_, i) => ({ text: `Story ${i}`, screen: 'tabs' as Screen, page: 'stories' })),
            ...Array.from({ length: 4 }, (_, i) => ({ text: `Detail ${i}`, screen: 'detail' as Screen, page: 'detail' })),
        ].map((n, i) => ({ ...n, y: i * 50, asking: false, failedOnce: false }));
        const visible = (n: (typeof nodes)[number]) =>
            n.screen === ui.top && (n.screen === 'detail' || n.page === ui.page);
        const canAsk = (n: (typeof nodes)[number]) => isTranslationQueueActive() && visible(n);

        function ask(n: (typeof nodes)[number]): void {
            if (cache.has(n.text) || n.asking || !canAsk(n)) return;
            n.asking = true;
            void translateTextDetailed(n.text, 'fr', { priority: n.y }).then((r) => {
                n.asking = false;
                if (r.status === 'ok') cache.set(n.text, r.text!);
                else if (r.status === 'dropped') ask(n);
                else if (r.status === 'failed' && !n.failedOnce) {
                    n.failedOnce = true;
                    ask(n);
                }
            });
        }
        const askAll = () => nodes.forEach(ask);

        askAll();
        await jest.advanceTimersByTimeAsync(400);
        // Swipe to Stories (TabPages' pick), then the app goes away mid-flight and comes back.
        ui.page = 'stories';
        bumpTranslationEpoch('page:stories');
        askAll();
        await jest.advanceTimersByTimeAsync(100);
        emit('background');
        await jest.advanceTimersByTimeAsync(2_000);
        emit('active');
        askAll();
        await jest.advanceTimersByTimeAsync(200);
        // Push a story, then pop back.
        ui.top = 'detail';
        bumpTranslationEpoch('/logged-in/news-detail/1');
        askAll();
        await jest.advanceTimersByTimeAsync(500);
        ui.top = 'tabs';
        bumpTranslationEpoch('/logged-in/app_container/feed');
        askAll();
        // Swipe back to the Feed.
        await jest.advanceTimersByTimeAsync(100);
        ui.page = 'feed';
        bumpTranslationEpoch('page:feed');
        askAll();
        await jest.runAllTimersAsync();
        // A node that timed out reads its late answer from the cache on its next render.
        askAll();
        await jest.runAllTimersAsync();

        const shown = nodes.filter(visible);
        expect(shown).toHaveLength(12);
        for (const n of shown) expect(cache.get(n.text)).toBe(`fr:${n.text}`);
        expect(isTranslationBlocked('fr')).toBe(false);
    });
});

describe('the breaker charges a text once', () => {
    it('five texts that each failed once do not block the language when they all retry in a row', async () => {
        await openGate('fr');
        const bad = ['B0', 'B1', 'B2', 'B3', 'B4'];
        mockOnTranslateTask.mockImplementation(async ({ input }: { input: string }) => {
            if (bad.includes(input)) throw new Error('Unable to Translate');
            return { translatedTexts: `fr:${input}` };
        });
        // Asked one at a time, so nothing batches.
        for (const t of bad) {
            const p = translateTextDetailed(t, 'fr');
            await jest.runAllTimersAsync();
            expect(await p).toEqual({ status: 'failed', text: null });
            const ok = translateTextDetailed(`Good after ${t}`, 'fr');
            await jest.runAllTimersAsync();
            expect((await ok).status).toBe('ok');
        }
        for (const t of bad) {
            const p = translateTextDetailed(t, 'fr');
            await jest.runAllTimersAsync();
            expect(await p).toEqual({ status: 'failed', text: null });
        }
        expect(isTranslationBlocked('fr')).toBe(false);
    });
});

describe('the settle hold is measured from the timeout', () => {
    it('a 90s probe that times out keeps the slot until it settles, so a retry probe waits', async () => {
        const first = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => first.promise);
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Hallo' }));
        const timedOut = probeTranslationLanguage('de');
        await jest.advanceTimersByTimeAsync(90_100);
        expect(await timedOut).toBe('timeout');

        const retry = probeTranslationLanguage('de');
        await jest.advanceTimersByTimeAsync(10_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        first.resolve({ translatedTexts: 'Hallo' });
        await jest.advanceTimersByTimeAsync(0);
        await jest.runAllTimersAsync();
        expect(await retry).toBe('success');
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(2);
    });

    it('frees the slot NATIVE_SETTLE_CEILING_MS after a probe timeout when the call never settles', async () => {
        mockOnTranslateTask.mockImplementationOnce(() => new Promise(() => {}));
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Hallo' }));
        void probeTranslationLanguage('de');
        await jest.advanceTimersByTimeAsync(90_000);
        const retry = probeTranslationLanguage('de');
        await jest.advanceTimersByTimeAsync(NATIVE_SETTLE_CEILING_MS - 100);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(200);
        await jest.runAllTimersAsync();
        expect(await retry).toBe('success');
    });
});

describe('a re-ask while the abandoned native call is still open', () => {
    it('awaits that call instead of making a second one', async () => {
        await openGate('fr');
        const slow = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => slow.promise);
        const first = translateTextDetailed('Slow title', 'fr');
        await jest.advanceTimersByTimeAsync(20_100);
        expect(await first).toEqual({ status: 'failed', text: null });

        // Once its retry is due (30s), still inside the 45s the call is held open.
        await jest.advanceTimersByTimeAsync(30_000);
        const again = translateTextDetailed('Slow title', 'fr');
        await jest.advanceTimersByTimeAsync(5_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        slow.resolve({ translatedTexts: 'Titre lent' });
        expect(await again).toEqual({ status: 'ok', text: 'Titre lent' });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
    });

    it("answers 'failed' at the ceiling when the call never settles, then a new ask calls native", async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementationOnce(() => new Promise(() => {}));
        mockOnTranslateTask.mockImplementation(async () => ({ translatedTexts: 'Enfin' }));
        const first = translateTextDetailed('Wedged title', 'fr');
        await jest.advanceTimersByTimeAsync(20_100);
        await first;
        await jest.advanceTimersByTimeAsync(30_000);
        const again = translateTextDetailed('Wedged title', 'fr');
        await jest.advanceTimersByTimeAsync(NATIVE_SETTLE_CEILING_MS);
        expect(await again).toEqual({ status: 'failed', text: null });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);

        const third = translateTextDetailed('Wedged title', 'fr');
        await jest.runAllTimersAsync();
        expect(await third).toEqual({ status: 'ok', text: 'Enfin' });
    });
});

describe('the fast-error ladder retries only a cancellation', () => {
    it('a deterministic refusal on a batched text costs 2 native calls, and 3 with the one re-ask', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockImplementation(async ({ input }: { input: unknown }) => {
            const texts = typeof input === 'string' ? [input] : Object.values(input as Record<string, string>);
            if (texts.includes('Refused')) throw new Error('Unable to Translate');
            return {
                translatedTexts: typeof input === 'string'
                    ? `fr:${input}`
                    : Object.fromEntries(Object.entries(input as Record<string, string>).map(([k, v]) => [k, `fr:${v}`])),
            };
        });
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        void translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        const refused = translateTextDetailed('Refused', 'fr');
        const fine = translateTextDetailed('Fine', 'fr');
        head.resolve({ translatedTexts: 'tête' });
        await jest.runAllTimersAsync();

        const callsWithRefused = () => mockOnTranslateTask.mock.calls.filter(([a]) =>
            (typeof a.input === 'string' ? [a.input] : Object.values(a.input)).includes('Refused')).length;
        expect(await refused).toEqual({ status: 'failed', text: null });
        expect(await fine).toEqual({ status: 'ok', text: 'fr:Fine' });
        expect(callsWithRefused()).toBe(2);

        // Asked again once its retry is due.
        await jest.advanceTimersByTimeAsync(30_000);
        const reAsk = translateTextDetailed('Refused', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        expect(await reAsk).toEqual({ status: 'failed', text: null });
        expect(callsWithRefused()).toBe(3);
    });

    it('a cancellation still runs the 200, 600, 1800 ladder', async () => {
        await openGate('fr');
        mockOnTranslateTask.mockRejectedValue(new Error('The operation was cancelled.'));
        const p = translateTextDetailed('Cancelled', 'fr');
        await jest.runAllTimersAsync();
        expect(await p).toEqual({ status: 'failed', text: null });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(4);
    });
});

describe('the service retries a failed text in the one queue', () => {
    let emit: (mode: string) => void = () => {};
    const sinkCache = new Map<string, string>();
    beforeEach(async () => {
        setAppStateSource({
            currentState: 'active',
            addEventListener: (_t, fn) => {
                emit = fn;
                return { remove: () => { emit = () => {}; } };
            },
        });
        sinkCache.clear();
        setLateTranslationSink((text, _lang, translated) => sinkCache.set(text, translated));
        await openGate('fr');
    });
    afterEach(() => emit('active'));

    /** Fail these texts once, one at a time, so each retries alone or batches by the test's choice. */
    async function failOnce(...texts: string[]): Promise<void> {
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        for (const t of texts) {
            const p = translateTextDetailed(t, 'fr');
            await jest.advanceTimersByTimeAsync(0);
            expect(await p).toEqual({ status: 'failed', text: null });
        }
        mockOnTranslateTask.mockReset();
        mockOnTranslateTask.mockImplementation(async ({ input }: { input: unknown }) => ({
            translatedTexts: typeof input === 'string'
                ? `fr:${input}`
                : Object.fromEntries(Object.entries(input as Record<string, string>).map(([k, v]) => [k, `fr:${v}`])),
        }));
    }

    it('with no interest makes no call at the due time, then one as soon as interest rises', async () => {
        await failOnce('Late');
        const { result } = await renderHook(() => useTextTranslationFailed('Late', 'fr'));
        expect(result.current).toBe(true);

        await jest.advanceTimersByTimeAsync(60_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();

        let release!: () => void;
        await act(async () => {
            release = retainTranslationInterest('Late', 'fr');
            await jest.advanceTimersByTimeAsync(0);
        });
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(sinkCache.get('Late')).toBe('fr:Late');
        expect(result.current).toBe(false);
        release();
    });

    it('two nodes showing the same text produce one retry', async () => {
        await failOnce('Shared');
        const a = retainTranslationInterest('Shared', 'fr');
        const b = retainTranslationInterest('Shared', 'fr');
        await jest.advanceTimersByTimeAsync(30_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(sinkCache.get('Shared')).toBe('fr:Shared');
        a();
        b();
    });

    it('goes behind fresh work queued at the same moment, and batches with other retries', async () => {
        await failOnce('Retry A', 'Retry B');
        const releases = [retainTranslationInterest('Retry A', 'fr'), retainTranslationInterest('Retry B', 'fr')];
        // Hold the slot across the due time so the retries and fresh work queue together.
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        await jest.advanceTimersByTimeAsync(29_000);
        void translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(1_000);
        void translateTextDetailed('Fresh', 'fr', { priority: 900 });
        head.resolve({ translatedTexts: 'tête' });
        await jest.advanceTimersByTimeAsync(0);
        await jest.advanceTimersByTimeAsync(0);

        const inputs = mockOnTranslateTask.mock.calls.map(([a]) => a.input);
        // Head alone, then ONE batch: fresh first, the retries after it.
        expect(inputs[1]).toEqual({ 0: 'Fresh', 1: 'Retry A', 2: 'Retry B' });
        expect(sinkCache.get('Retry B')).toBe('fr:Retry B');
        releases.forEach((r) => r());
    });

    it('three failed retries, then nothing', async () => {
        await failOnce('Doomed');
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        const release = retainTranslationInterest('Doomed', 'fr');
        await jest.advanceTimersByTimeAsync(30_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(120_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(2);
        await jest.advanceTimersByTimeAsync(600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);
        expect(isTextFailureExhausted('Doomed', 'fr')).toBe(true);
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);
        release();
    });

    it('a queued retry survives a route change and dispatches with no change of interest', async () => {
        await failOnce('Kept');
        const release = retainTranslationInterest('Kept', 'fr');
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        await jest.advanceTimersByTimeAsync(29_000);
        void translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(1_000);
        // The retry is queued behind the head; the reader pops a screen.
        bumpTranslationEpoch('/logged-in/app_container/feed');
        head.resolve({ translatedTexts: 'tête' });
        await jest.advanceTimersByTimeAsync(0);
        await jest.advanceTimersByTimeAsync(0);
        expect(mockOnTranslateTask.mock.calls.map(([a]) => a.input)).toEqual(['Head', 'Kept']);
        expect(sinkCache.get('Kept')).toBe('fr:Kept');
        release();
    });

    it('a queued retry whose interest is gone by dispatch goes back to owed, and runs when interest returns', async () => {
        await failOnce('Fickle', 'Other fail');
        const release = retainTranslationInterest('Fickle', 'fr');
        const head = deferredNative();
        mockOnTranslateTask.mockImplementationOnce(() => head.promise);
        await jest.advanceTimersByTimeAsync(29_000);
        void translateTextDetailed('Head', 'fr');
        await jest.advanceTimersByTimeAsync(1_000);
        release();
        head.resolve({ translatedTexts: 'tête' });
        await jest.advanceTimersByTimeAsync(0);
        await jest.advanceTimersByTimeAsync(0);
        expect(mockOnTranslateTask.mock.calls.map(([a]) => a.input)).toEqual(['Head']);

        const again = retainTranslationInterest('Fickle', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        expect(mockOnTranslateTask.mock.calls.map(([a]) => a.input)).toEqual(['Head', 'Fickle']);
        expect(sinkCache.get('Fickle')).toBe('fr:Fickle');
        again();
    });

    it('backgrounded at the due time, the retry runs once the app is active again', async () => {
        await failOnce('Away');
        const release = retainTranslationInterest('Away', 'fr');
        emit('background');
        await jest.advanceTimersByTimeAsync(40_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
        emit('active');
        await jest.advanceTimersByTimeAsync(0);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(sinkCache.get('Away')).toBe('fr:Away');
        release();
    });
});

describe('the quiet re-verify of a breaker-blocked language', () => {
    let emit: (mode: string) => void = () => {};
    beforeEach(() => {
        setAppStateSource({
            currentState: 'active',
            addEventListener: (_t, fn) => {
                emit = fn;
                return { remove: () => { emit = () => {}; } };
            },
        });
    });
    afterEach(() => emit('active'));

    /** Verify the language, then open its breaker with five texts that each fail once. */
    async function blockVerified(code: string): Promise<void> {
        await openGate(code);
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        for (let i = 0; i < VERIFIED_TRANSLATION_FAILURE_THRESHOLD; i++) {
            const p = translateTextDetailed(`Bad ${i}`, code);
            await jest.advanceTimersByTimeAsync(0);
            await p;
        }
        expect(isTranslationBlocked(code)).toBe(true);
        mockOnTranslateTask.mockReset();
    }

    it('one ordinary call 5 minutes after the block; success lifts the block', async () => {
        await blockVerified('fr');
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Bonjour' });
        await jest.advanceTimersByTimeAsync(5 * 60_000 - 1_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(typeof mockOnTranslateTask.mock.calls[0][0].input).toBe('string');
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('retries the re-verify at 5, 15 and 60 minutes; the third succeeding unblocks', async () => {
        await blockVerified('fr');
        mockOnTranslateTask
            .mockRejectedValueOnce(new Error('Unable to Translate'))
            .mockRejectedValueOnce(new Error('Unable to Translate'))
            .mockResolvedValueOnce({ translatedTexts: 'Bonjour' });
        expect(TRANSLATION_REVERIFY_BACKOFF_MS).toEqual([300_000, 900_000, 3_600_000]);
        await jest.advanceTimersByTimeAsync(300_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(900_000 - 1_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(1_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(2);
        expect(isTranslationBlocked('fr')).toBe(true);
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('three failed re-verifies, then no fourth', async () => {
        await blockVerified('fr');
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        await jest.advanceTimersByTimeAsync(300_000 + 900_000 + 3_600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);
        expect(isTranslationBlocked('fr')).toBe(true);
        await jest.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);
    });

    it('backgrounded at 5 minutes, it runs once the app is active', async () => {
        await blockVerified('fr');
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Bonjour' });
        emit('background');
        await jest.advanceTimersByTimeAsync(10 * 60_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
        emit('active');
        await jest.advanceTimersByTimeAsync(0);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(isTranslationBlocked('fr')).toBe(false);
    });

    it('a permanent block never re-verifies', async () => {
        await openGate('fr');
        mockDevice.isDevice = false;
        try {
            const p = translateTextDetailed('Anything', 'fr');
            await jest.advanceTimersByTimeAsync(0);
            expect(await p).toEqual({ status: 'skipped', text: null });
            expect(isTranslationBlocked('fr')).toBe(true);
        } finally {
            mockDevice.isDevice = true;
        }
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
    });

    it('an unverified language never re-verifies', async () => {
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        const probe = probeTranslationLanguage('de');
        await jest.runAllTimersAsync();
        expect(await probe).toBe('failed');
        expect(isTranslationBlocked('de')).toBe(true);
        const calls = mockOnTranslateTask.mock.calls.length;
        await jest.advanceTimersByTimeAsync(3_600_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(calls);
    });
});

describe('a language verified on this device in an earlier launch', () => {
    const AsyncStorage = (jest.requireMock('@react-native-async-storage/async-storage') as {
        default: {
            getItem(k: string): Promise<string | null>;
            setItem(k: string, v: string): Promise<void>;
            removeItem(k: string): Promise<void>;
        };
    }).default;
    const stored = async () => JSON.parse((await AsyncStorage.getItem(DEVICE_VERIFIED_LANGUAGES_KEY)) ?? '[]') as string[];

    beforeEach(async () => {
        await AsyncStorage.removeItem(DEVICE_VERIFIED_LANGUAGES_KEY);
        await loadDeviceVerifiedLanguages();
    });

    it('is written on the first successful native translation into it', async () => {
        await openGate('fr');
        await jest.advanceTimersByTimeAsync(0);
        expect(await stored()).toEqual(['fr']);
    });

    it('a launch verify failure leaves it blocked (not gated), and the 5 minute re-verify recovers it', async () => {
        await AsyncStorage.setItem(DEVICE_VERIFIED_LANGUAGES_KEY, JSON.stringify(['fr']));
        await loadDeviceVerifiedLanguages();
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        const probe = probeTranslationLanguage('fr', 20_000);
        await jest.advanceTimersByTimeAsync(5_000);
        expect(await probe).toBe('failed');
        await noteLaunchVerifyFailed('fr');
        expect(getTranslationFailure('fr')?.permanent).toBe(false);

        mockOnTranslateTask.mockReset();
        mockOnTranslateTask.mockResolvedValue({ translatedTexts: 'Bonjour' });
        await jest.advanceTimersByTimeAsync(300_000);
        expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
        expect(isTranslationBlocked('fr')).toBe(false);
        expect(isTranslationVerified('fr')).toBe(true);
    });

    it('never verified on this device: a launch verify failure leaves it gated, unblocked, never re-verified', async () => {
        mockOnTranslateTask.mockRejectedValue(new Error('Unable to Translate'));
        const probe = probeTranslationLanguage('fr', 20_000);
        await jest.advanceTimersByTimeAsync(5_000);
        expect(await probe).toBe('failed');
        await noteLaunchVerifyFailed('fr');
        expect(isTranslationBlocked('fr')).toBe(false);

        mockOnTranslateTask.mockReset();
        const p = translateTextDetailed('Headline', 'fr');
        await jest.advanceTimersByTimeAsync(0);
        expect(await p).toEqual({ status: 'skipped', text: null });
        await jest.advanceTimersByTimeAsync(3 * 3_600_000);
        expect(mockOnTranslateTask).not.toHaveBeenCalled();
    });

    it("a probe ending 'language-unsupported' clears the mark", async () => {
        await AsyncStorage.setItem(DEVICE_VERIFIED_LANGUAGES_KEY, JSON.stringify(['sw', 'fr']));
        await loadDeviceVerifiedLanguages();
        expect(await probeTranslationLanguage('sw')).toBe('language-unsupported');
        await jest.advanceTimersByTimeAsync(0);
        expect(await stored()).toEqual(['fr']);
    });
});
