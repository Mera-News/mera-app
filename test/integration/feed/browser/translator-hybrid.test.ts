// Hybrid page translation at the translator seam: ML Kit drafts first, the cloud sharpens body text.
// Faked at the edges: the phone's translator, the model store and the client's cloud call.
import { PAGE_EMPTY, PAGE_FAILED, PAGE_STALLED } from '@/lib/browser/browser-faults';
import { __resetBrowserFaultsForTests } from '@/lib/browser/report-fault';
import { CLOUD_CALL_MS, CLOUD_CALLS_AT_ONCE, CLOUD_NODES_PER_PAGE, CLOUD_REPLY_MS, SECOND_ASK_WAIT_MS, createPageTranslator, endPageTranslation, type TranslatorNote } from '@/lib/browser/translator';
import logger from '@/lib/logger';
import { useNetworkStore } from '@/lib/stores/network-store';
import { effectiveTranslationMode } from '@/lib/browser/effective-mode';
import { detectLanguage } from '@/lib/lang-packs';
import { translatePageBatch } from '@/lib/translation-service';
import { getModels, refreshModels } from '@/lib/translation/language-models';

jest.mock('@/lib/lang-packs', () => ({ langPackStatus: jest.fn(), detectLanguage: jest.fn(async () => 'de'), mlkitLanguages: () => [], downloadedModels: async () => [] }));
jest.mock('@/lib/translation-service', () => ({ bumpPageEpoch: jest.fn(() => 1), translatePageBatch: jest.fn() }));

const mockStates: Record<string, string> = {};
jest.mock('@/lib/translation/language-models', () => ({
  usesMlKit: () => true,
  mlkitAvailable: () => true,
  mlkitCodeOf: (c: string) => (['de', 'en'].includes(c) ? c : null),
  refreshModels: jest.fn(async () => {}),
  getModels: jest.fn(),
  useLanguageModels: { getState: () => ({ states: mockStates }) },
}));

const mockCloud = jest.fn();
jest.mock('@/lib/llm/translate-page', () => ({ TRANSLATE_MAX_ITEMS: 40, TRANSLATE_MAX_CHARS: 4000, translatePageCloud: (...a: unknown[]) => mockCloud(...a) }));
jest.mock('@/lib/llm/on-device-gate', () => ({ cloudAllowed: async () => true }));

const ml = translatePageBatch as jest.Mock;
const roles = ['headline', 'article', 'other'] as ('headline' | 'article' | 'other')[];
const texts = ['h', 'a', 'o'];
const pg = (declaredLanguage = 'de') => ({ url: 'https://pub.com/x', declaredLanguage, sample: 'hallo' });

const make = (mode: 'hybrid' | 'device' = 'hybrid', isOn = () => true) => {
  const notes: TranslatorNote[] = [];
  const tr = createPageTranslator({ target: 'en', appLanguage: 'en', enabled: true, isOn, mode, onNote: (n) => notes.push(n) });
  return { tr, notes };
};

beforeEach(() => {
  mockCloud.mockReset().mockImplementation(async (t: string[]) => t.map((x) => `C:${x}`));
  ml.mockReset().mockImplementation(async (t: string[]) => t.map((x) => `M:${x}`));
  (getModels as jest.Mock).mockReset();
  (refreshModels as jest.Mock).mockClear();
  (detectLanguage as jest.Mock).mockResolvedValue('de');
  Object.assign(mockStates, { de: 'onPhone', en: 'onPhone' });
});

describe('effective mode', () => {
  it('is device when stored device or On this phone processing, else hybrid (a stored cloud reads as hybrid)', () => {
    expect(effectiveTranslationMode('device', false)).toBe('device');
    expect(effectiveTranslationMode('hybrid', true)).toBe('device');
    expect(effectiveTranslationMode('hybrid', false)).toBe('hybrid');
    expect(effectiveTranslationMode('cloud', false)).toBe('hybrid');
  });
});

describe('hybrid routing', () => {
  // Owner flow: body text goes to the cloud at once, the phone translates every node in parallel, and the
  // phone's text shows without waiting; the cloud never sees other text while the phone can do it.
  it('shows the phone\'s text for every node before the cloud answers; the cloud gets body text only', async () => {
    let answer!: (v: (string | null)[]) => void;
    mockCloud.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual([{ draft: 'M:h' }, { draft: 'M:a' }, 'M:o']);
    expect(mockCloud.mock.calls.map((c) => c[0])).toEqual([['h', 'a']]);
    expect(tr.cacheTag).toBe('hybrid');
    // The cloud lands later and replaces the drafts through refine, with no second call.
    answer(['C:h', 'C:a']);
    expect(await tr.refine?.(['h', 'a'], 'de', 'en', ['headline', 'article'])).toEqual(['C:h', 'C:a']);
    expect(mockCloud).toHaveBeenCalledTimes(1);
  });

  it('the cloud landing first is final for body text; the phone fills only the other text', async () => {
    let phone!: () => void;
    ml.mockImplementationOnce((t: string[]) => new Promise((r) => (phone = () => r(t.map((x) => `M:${x}`)))));
    const { tr } = make();
    await tr.resolveSource(pg());
    const out = tr.translate(texts, 'de', 'en', roles);
    await new Promise((r) => setImmediate(r)); // the cloud answers while the phone is still at work
    phone();
    expect(await out).toEqual(['C:h', 'C:a', 'M:o']);
  });

  it('refine sends only what it is given to the cloud; nulls keep the draft', async () => {
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await tr.refine?.(['h', 'a'], 'de', 'en', ['headline', 'article'])).toEqual(['C:h', 'C:a']);
    expect(mockCloud.mock.calls[0][0]).toEqual(['h', 'a']);
    mockCloud.mockResolvedValueOnce([null, 'C:a']);
    expect(await tr.refine?.(['h', 'a'], 'de', 'en', ['headline', 'article'])).toEqual([null, 'C:a']);
    expect(notes.filter((n) => n.kind === 'cloudFailed')).toEqual([]);
  });

  it('a cloud that stays down keeps the phone\'s drafts and says nothing', async () => {
    let fail!: (e: Error) => void;
    mockCloud.mockRejectedValue(new Error('offline')).mockImplementationOnce(() => new Promise((_, r) => (fail = r)));
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual([{ draft: 'M:h' }, { draft: 'M:a' }, 'M:o']);
    fail(new Error('offline'));
    expect(await tr.refine?.(['h', 'a'], 'de', 'en', ['headline', 'article'])).toEqual([null, null]);
    expect(notes.filter((n) => n.kind === 'cloudFailed')).toEqual([]);
  });

  it('a cloud failure with no drafts gives today\'s error line and throws', async () => {
    Object.assign(mockStates, { de: 'none' });
    (getModels as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    mockCloud.mockRejectedValue(Object.assign(new Error('x'), { reason: 'offline' }));
    await expect(tr.translate(texts, 'de', 'en', roles)).rejects.toThrow();
    expect(notes.filter((n) => n.kind === 'cloudFailed')).toEqual([{ kind: 'cloudFailed', reason: 'offline' }]);
  });

  it('an ML Kit batch that is lost (a throw or the breaker) goes to the cloud as final, other text included', async () => {
    ml.mockImplementation(async (t: string[]) => t.map(() => null));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['C:h', 'C:a', 'C:o']);
  });

  it('an ML Kit batch that throws goes to the cloud as final, other text included', async () => {
    ml.mockRejectedValue(new Error('native'));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['C:h', 'C:a', 'C:o']);
  });

  it('a body node the phone missed keeps its original until the cloud\'s text; an other node it missed stays original', async () => {
    mockCloud.mockImplementationOnce(() => new Promise(() => {}));
    ml.mockImplementation(async (t: string[]) => t.map((x) => (x === 'h' || x === 'o' ? null : `M:${x}`)));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual([{ draft: 'h' }, { draft: 'M:a' }, null]);
    expect(mockCloud.mock.calls.flatMap((c) => c[0])).toEqual(['h', 'a']);
  });

  it('an unsupported pair goes to the cloud as final, other text included', async () => {
    (detectLanguage as jest.Mock).mockResolvedValue('xx');
    const { tr } = make();
    await tr.resolveSource(pg('xx'));
    expect(await tr.translate(texts, 'xx', 'en', roles)).toEqual(['C:h', 'C:a', 'C:o']);
    expect(ml).not.toHaveBeenCalled();
  });
});

// Owner report: the language pack was on the phone, yet nothing showed until the cloud finished. A walker
// batch holds up to 40 nodes of up to 2000 chars; translatePageBatch translates the first 4000 chars and
// answers null for the rest (translation-service.ts), and those body nodes were awaited from the cloud
// inside the same batch, holding back the phone's drafts with them.
describe('the phone never waits for the cloud', () => {
  // translatePageBatch as it ships: past 4000 chars in one call, the tail comes back null.
  const capped = async (t: string[]) => {
    let chars = 0;
    return t.map((x) => ((chars += x.length) <= 4000 ? `M:${x}` : null));
  };
  const para = (i: number) => `p${i}`.padEnd(500, 'x');

  it('shows the phone\'s text for a long article batch before the cloud answers', async () => {
    ml.mockImplementation(capped);
    mockCloud.mockImplementation(() => new Promise(() => {})); // the cloud never answers
    const { tr } = make();
    await tr.resolveSource(pg());
    const batch = Array.from({ length: 20 }, (_, i) => para(i));
    const out = await Promise.race([tr.translate(batch, 'de', 'en', batch.map(() => 'article')), new Promise((r) => setTimeout(() => r('waited'), 200))]);
    expect(out).not.toBe('waited');
    expect((out as { draft: string }[]).every((x) => x.draft === `M:${batch[(out as unknown[]).indexOf(x)]}`)).toBe(true);
  });
});

describe('model still downloading', () => {
  const land = (ok: boolean) => {
    let done!: (v: boolean) => void;
    (getModels as jest.Mock).mockReturnValue(new Promise<boolean>((r) => (done = r)));
    return () => done(ok);
  };

  beforeEach(() => Object.assign(mockStates, { de: 'none' }));

  it('sends body text to the cloud as final, never the other text, and notes the model with its page', async () => {
    const landed = land(true);
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['C:h', 'C:a', null]);
    expect(mockCloud.mock.calls[0][0]).toEqual(['h', 'a']);
    landed();
    await new Promise((r) => setImmediate(r));
    const engine = notes.find((n) => n.kind === 'engine') as { page: number };
    expect(notes).toContainEqual({ kind: 'modelReady', page: engine.page });
    // The retried other text now goes to the phone.
    expect(await tr.translate(['o'], 'de', 'en', ['other'])).toEqual(['M:o']);
  });

  it.each([
    ['fails', () => land(false)],
    ['throws', () => { let fail!: (e: Error) => void; (getModels as jest.Mock).mockReturnValue(new Promise((_, r) => (fail = r))); return () => fail(new Error('x')); }],
  ])('a download that %s sends the waiting other text to the cloud on retry', async (_n, arm) => {
    const settle = arm();
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['C:h', 'C:a', null]);
    settle();
    await new Promise((r) => setImmediate(r));
    const engine = notes.find((n) => n.kind === 'engine') as { page: number };
    expect(notes).toContainEqual({ kind: 'modelReady', page: engine.page });
    mockCloud.mockClear();
    expect(await tr.translate(['o'], 'de', 'en', ['other'])).toEqual(['C:o']);
    expect(mockCloud.mock.calls[0][0]).toEqual(['o']);
    expect(ml).not.toHaveBeenCalled();
  });

  it('a model that lands before the cloud answers translates every node on the phone at once', async () => {
    const landed = land(true);
    mockCloud.mockImplementationOnce(() => new Promise(() => {}));
    const { tr } = make();
    await tr.resolveSource(pg());
    const out = tr.translate(texts, 'de', 'en', roles);
    Object.assign(mockStates, { de: 'onPhone' });
    landed();
    expect(await out).toEqual([{ draft: 'M:h' }, { draft: 'M:a' }, 'M:o']);
    expect(mockCloud.mock.calls.map((c) => c[0])).toEqual([['h', 'a']]);
  });

  it('a model that lands for a page the reader left is ignored', async () => {
    const landed = land(true);
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    (getModels as jest.Mock).mockReturnValue(new Promise(() => {}));
    await tr.resolveSource(pg()); // the next page supersedes it
    landed();
    await new Promise((r) => setImmediate(r));
    expect(notes.some((n) => n.kind === 'modelReady')).toBe(false);
  });
});

describe('forced device (On this phone processing)', () => {
  it('never reaches the cloud, and translates with ML Kit straight', async () => {
    ml.mockImplementation(async (t: string[]) => t.map((x) => `M:${x}`));
    const { tr } = make('device');
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['M:h', 'M:a', 'M:o']);
    expect(mockCloud).not.toHaveBeenCalled();
    expect(tr.cacheTag).toBe('device');
  });

  // translatePageBatch answers only its first 4000 chars; a long article batch must still translate whole.
  it('translates a long article batch fully, in calls that fit', async () => {
    ml.mockImplementation(async (t: string[]) => {
      let chars = 0;
      return t.map((x) => ((chars += x.length) <= 4000 ? `M:${x}` : null));
    });
    const { tr } = make('device');
    await tr.resolveSource(pg());
    const batch = Array.from({ length: 20 }, (_, i) => `p${i}`.padEnd(500, 'x'));
    expect(await tr.translate(batch, 'de', 'en', batch.map(() => 'article'))).toEqual(batch.map((x) => `M:${x}`));
    expect(mockCloud).not.toHaveBeenCalled();
  });
});

describe('a stage that hit its time limit', () => {
  const spy = jest.spyOn(logger, 'captureMessage').mockReturnValue('');
  beforeEach(() => {
    __resetBrowserFaultsForTests();
    endPageTranslation();
    spy.mockClear();
  });

  it('reports one error with the stage, the engine, counts and a duration, and nothing about the page', async () => {
    const { tr } = make();
    await tr.resolveSource({ url: 'https://pub.com/secret-story', declaredLanguage: 'de', sample: 'geheim' });
    await tr.translate(texts, 'de', 'en', roles);
    tr.onStalled?.({ stage: 'refining', ms: 120_000, batches: 3, refines: 1, shown: 90, drafts: 12 });
    // The whole call, exactly: a new field must be argued for here. No address, site, language, title or text.
    expect(spy.mock.calls).toEqual([[
      PAGE_STALLED,
      { level: 'error', extra: { stage: 'refining', engine: 'cloud', phone: 'ready', ms: 120_000, batches: 3, refines: 1, shown: 90, drafts: 12, cloudNodes: 2, cloudFails: 0 } },
    ]]);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/https?:|pub\.com|secret|geheim|"de"|"en"/);
  });
});

describe('what a page\'s cloud calls came to', () => {
  const spy = jest.spyOn(logger, 'captureMessage').mockReturnValue('');
  const failed = (reason: string, cause?: unknown) => Object.assign(new Error('Page translation'), { reason, cause });
  const read = async (n: number, from = 0) => {
    const { tr } = make();
    await tr.resolveSource({ url: 'https://pub.com/secret-story', declaredLanguage: 'de', sample: 'geheim' });
    for (let b = 0; b < n; b++) {
      const t = Array.from({ length: 40 }, (_, i) => `geheim ${from}-${b}-${i}`);
      await tr.translate(t, 'de', 'en', t.map(() => 'article' as const));
      const refined = tr.refine?.(t, 'de', 'en', t.map(() => 'article' as const));
      await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS);
      await refined;
    }
    return tr;
  };
  const calls = () => spy.mock.calls.map(([message, o]) => [message, { ...o, extra: { ...o?.extra, ms: typeof o?.extra?.ms } }]);

  beforeEach(() => {
    jest.useFakeTimers();
    __resetBrowserFaultsForTests();
    endPageTranslation(); // the page of the test before this one
    spy.mockClear();
    useNetworkStore.setState({ isConnected: true });
  });
  afterEach(() => {
    jest.useRealTimers();
    useNetworkStore.setState({ isConnected: true });
  });

  it('reports a page whose every cloud batch failed, once, when the page ends', async () => {
    mockCloud.mockRejectedValue(failed('failed'));
    await read(3);
    expect(spy).not.toHaveBeenCalled();
    endPageTranslation();
    endPageTranslation();
    // The whole call, exactly: a new field must be argued for here.
    expect(calls()).toEqual([[PAGE_FAILED, { level: 'error', extra: { stage: 'cloud', engine: 'cloud', phone: 'ready', ms: 'number', cloudNodes: 80, cloudFails: 2 } }]]);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/https?:|pub\.com|secret|geheim|"de"|"en"/);
  });

  it.each([
    ['offline', () => mockCloud.mockRejectedValue(failed('offline'))],
    ['busy', () => mockCloud.mockRejectedValue(failed('busy'))],
    ['a request that got no answer', () => mockCloud.mockRejectedValue(failed('failed', new TypeError('Network request failed')))],
    ['a dead session', () => mockCloud.mockRejectedValue(failed('failed', Object.assign(new Error('no'), { statusCode: 401 })))],
    ['one batch that worked', () => mockCloud.mockRejectedValueOnce(failed('failed'))],
    ['the phone offline by the end', () => { mockCloud.mockRejectedValue(failed('failed')); useNetworkStore.setState({ isConnected: false }); }],
  ])('says nothing for %s', async (_name, arrange) => {
    arrange();
    await read(2);
    endPageTranslation();
    expect(spy).not.toHaveBeenCalled();
  });

  it('reports the share of text that came back empty, over a fifth, for a page of real size', async () => {
    mockCloud.mockImplementation(async (t: string[]) => t.map((x, i) => (i % 4 ? `C:${x}` : null)));
    await read(1); // 40 texts: too few to judge
    endPageTranslation();
    expect(spy).not.toHaveBeenCalled();
    await read(2);
    endPageTranslation();
    expect(calls()).toEqual([[PAGE_EMPTY, { level: 'error', extra: { stage: 'cloud', engine: 'cloud', phone: 'ready', ms: 'number', cloudNodes: 80, cloudFails: 0, emptyPercent: 25 } }]]);
  });

  it('stops at three in one launch, however many pages go wrong', async () => {
    mockCloud.mockRejectedValue(failed('failed'));
    for (let i = 0; i < 8; i++) await read(1, i);
    endPageTranslation();
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

// Owner report: "Sometimes, the llm translation is not happening." One lost call left the phone's words for good.
describe('article text the cloud lost is asked once more', () => {
  const FULL = [{ kind: 'engine', engine: 'cloud', page: expect.any(Number) }];
  const PHONE = { kind: 'phoneOnly', page: expect.any(Number) };
  const lost = () => Object.assign(new Error('x'), { reason: 'failed' });
  const ok = async (t: string[]) => t.map((x) => `C:${x}`);
  const hangs = (_t: string[], _s: string, _g: string, o: { signal: AbortSignal }) =>
    new Promise<string[]>((_, no) => o.signal.addEventListener('abort', () => no(lost())));
  const asked = () => mockCloud.mock.calls.map((c) => c[0]);
  type Out = Awaited<ReturnType<ReturnType<typeof make>['tr']['translate']>>;
  // What the reader ends with: the batch, then a refine for every draft in it, as the walker sends it.
  const read = async (tr: ReturnType<typeof make>['tr'], t: string[], r: typeof roles) => {
    const settle = async <T,>(p: Promise<T>) => {
      let out: { v: T } | undefined;
      p.then((v) => (out = { v }));
      for (let ms = 0; !out && ms < 60_000; ms += 500) await jest.advanceTimersByTimeAsync(500);
      return out!.v;
    };
    const first: Out = await settle(tr.translate(t, 'de', 'en', r));
    const at = t.map((_, i) => i).filter((i) => first[i] !== null && typeof first[i] === 'object');
    const second = at.length ? await settle(tr.refine!(at.map((i) => t[i]), 'de', 'en', at.map((i) => r[i]))) : [];
    return first.map((x, i) => (x !== null && typeof x === 'object' ? second[at.indexOf(i)] ?? x.draft : x));
  };
  // Four calls' worth of paragraphs, and one other text.
  const long = [...['a', 'b', 'c', 'd'].map((c) => c.repeat(1500)), 'o'];
  const longRoles = [...Array(4).fill('article'), 'other'] as typeof roles;
  const cloudText = [...long.slice(0, 4).map((x) => `C:${x}`), 'M:o'];

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each<[string, () => void]>([
    ['every call failing before the phone answers', () => { mockCloud.mockImplementation(ok); for (let i = 0; i < 4; i++) mockCloud.mockRejectedValueOnce(lost()); }],
    ['every call failing after the phone answered', () => { mockCloud.mockImplementation(ok); for (let i = 0; i < 4; i++) mockCloud.mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(lost()), 300))); }],
    ['one call of four failing', () => mockCloud.mockImplementation(ok).mockRejectedValueOnce(lost())],
    ['one call out of time', () => mockCloud.mockImplementation(ok).mockImplementationOnce(hangs)],
    ['one text coming back empty', () => mockCloud.mockImplementation(ok).mockResolvedValueOnce([null])],
  ])('%s ends with the cloud\'s text everywhere', async (_n, arrange) => {
    arrange();
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await read(tr, long, longRoles)).toEqual(cloudText);
    expect(asked().flat()).not.toContain('o');
    expect(notes).toEqual(FULL);
  });

  it('asks again for a text that stands twice in the batch', async () => {
    mockCloud.mockImplementation(ok).mockRejectedValueOnce(lost());
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await read(tr, ['a', 'a'], ['article', 'article'])).toEqual(['C:a', 'C:a']);
  });

  it('covers a phone that translated nothing: the original waits for the second answer', async () => {
    ml.mockImplementation(async (t: string[]) => t.map(() => null));
    mockCloud.mockImplementation(async (t: string[]) => (asked().length === 1 ? Promise.reject(lost()) : ok(t)));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await read(tr, texts, roles)).toEqual(['C:h', 'C:a', 'C:o']);
  });

  it('with neither the phone nor the cloud, the reader is told', async () => {
    ml.mockImplementation(async (t: string[]) => t.map(() => null));
    mockCloud.mockRejectedValue(lost());
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await read(tr, ['h', 'a'], ['headline', 'article'])).toEqual(['h', 'a']);
    expect(notes).toEqual([...FULL, { kind: 'cloudFailed', reason: 'failed' }]);
  });

  it('a pair with no phone model: the cloud\'s missing article text is asked again, other text is not', async () => {
    (detectLanguage as jest.Mock).mockResolvedValue('xx');
    mockCloud.mockImplementation(ok).mockResolvedValueOnce([null, 'C:a', null]);
    const { tr } = make();
    await tr.resolveSource(pg('xx'));
    expect(await read(tr, texts, roles)).toEqual(['C:h', 'C:a', null]);
    expect(asked()).toEqual([['h', 'a', 'o'], ['h']]);
  });

  it('asks once more and never again, then the chip is told only the phone translated; later text brings the cloud back', async () => {
    mockCloud.mockRejectedValue(lost());
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    expect(await read(tr, texts, roles)).toEqual(['M:h', 'M:a', 'M:o']);
    expect(await read(tr, texts, roles)).toEqual(['M:h', 'M:a', 'M:o']); // the same text under another batch
    expect(asked().slice(0, 2)).toEqual([['h', 'a'], ['h', 'a']]);
    expect(asked().length).toBe(3); // the second batch's own first ask; no third ask from a refine
    expect(notes).toEqual([...FULL, PHONE]);
    const next = make();
    mockCloud.mockReset().mockRejectedValue(lost());
    await next.tr.resolveSource(pg());
    await read(next.tr, ['h'], ['headline']);
    mockCloud.mockImplementation(ok);
    expect(await read(next.tr, ['later'], ['article'])).toEqual(['C:later']);
    expect(next.notes).toEqual([...FULL, PHONE, ...FULL]);
  });

  it('a second ask that works keeps the cloud on the chip', async () => {
    mockCloud.mockImplementation(ok).mockRejectedValueOnce(lost());
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    await read(tr, texts, roles);
    expect(notes).toEqual(FULL);
  });

  it('text never sent (the page cap, or a cloud given up on) gets no second ask', async () => {
    mockCloud.mockImplementation(ok);
    const { tr } = make();
    await tr.resolveSource(pg());
    for (let i = 0; i < CLOUD_NODES_PER_PAGE; i += 40) await read(tr, Array.from({ length: 40 }, (_, k) => `n${i + k}`), Array(40).fill('article'));
    mockCloud.mockClear();
    expect(await tr.translate(['over'], 'de', 'en', ['article'])).toEqual(['M:over']); // final: no refine to wait for
    expect(mockCloud).not.toHaveBeenCalled();
    mockCloud.mockRejectedValue(lost());
    await tr.resolveSource(pg());
    for (const t of ['a', 'b']) await read(tr, [t], ['article']);
    mockCloud.mockClear();
    expect(await tr.translate(['c'], 'de', 'en', ['article'])).toEqual(['M:c']);
    expect(mockCloud).not.toHaveBeenCalled();
  });

  it('two calls out of time still answer inside the module\'s window, and leaving the page asks nothing more', async () => {
    mockCloud.mockImplementation(hangs);
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    await tr.translate(['a'], 'de', 'en', ['article']);
    let out: unknown;
    void tr.refine!(['a'], 'de', 'en', ['article']).then((r) => (out = r));
    await jest.advanceTimersByTimeAsync(CLOUD_REPLY_MS);
    expect(out).toEqual([null]);
    expect(mockCloud).toHaveBeenCalledTimes(2);
    await tr.resolveSource(pg());
    await tr.translate(['b'], 'de', 'en', ['article']);
    void tr.refine!(['b'], 'de', 'en', ['article']);
    notes.length = 0;
    await jest.advanceTimersByTimeAsync(CLOUD_CALL_MS + 10);
    endPageTranslation();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(mockCloud).toHaveBeenCalledTimes(3);
    expect(notes).toEqual([]);
  });
});

describe('the second ask stops where the first would', () => {
  const lost = () => Object.assign(new Error('x'), { reason: 'failed' });
  const calls = () => mockCloud.mock.calls.map((c) => c[0]);
  const slow = (ms: number) => () => new Promise((_, no) => setTimeout(() => no(lost()), ms));
  const FULL = { kind: 'engine', engine: 'cloud', page: expect.any(Number) };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('two failed batches end it, with no wait, and the chip hears that only the phone translated', async () => {
    mockCloud.mockImplementation(slow(100));
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    for (const t of ['a', 'b']) expect(await tr.translate([t], 'de', 'en', ['article'])).toEqual([{ draft: `M:${t}` }]);
    await jest.advanceTimersByTimeAsync(200);
    expect(await tr.refine!(['a', 'b'], 'de', 'en', ['article', 'article'])).toEqual([null, null]); // no timer moved
    expect(calls()).toEqual([['a'], ['b']]);
    expect(notes).toEqual([FULL, { kind: 'phoneOnly', page: expect.any(Number) }]);
  });

  it('two batches failing while one waits for its second ask end that too', async () => {
    mockCloud.mockRejectedValue(lost());
    const { tr } = make();
    await tr.resolveSource(pg());
    await tr.translate(['a'], 'de', 'en', ['article']);
    const out = tr.refine!(['a'], 'de', 'en', ['article']);
    await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS / 2);
    await tr.translate(['b'], 'de', 'en', ['article']);
    await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS);
    expect(await out).toEqual([null]);
    expect(calls()).toEqual([['a'], ['b']]);
  });

  it('a batch neither the phone nor the cloud translated, with no second ask left, is an error', async () => {
    ml.mockImplementation(async (t: string[]) => t.map(() => null));
    mockCloud.mockRejectedValue(lost());
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(['a'], 'de', 'en', ['article'])).toEqual([{ draft: 'a' }]); // one ask left
    await expect(tr.translate(['b'], 'de', 'en', ['article'])).rejects.toBeDefined();
    await expect(tr.translate(['c'], 'de', 'en', ['article'])).rejects.toBeDefined(); // never sent
    expect(calls()).toEqual([['a'], ['b']]);
  });

  it('another page during the wait ends it', async () => {
    mockCloud.mockRejectedValueOnce(lost());
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    await tr.translate(['a'], 'de', 'en', ['article']);
    void tr.refine!(['a'], 'de', 'en', ['article']);
    await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS / 2);
    await tr.resolveSource(pg());
    await jest.advanceTimersByTimeAsync(60_000);
    expect(calls()).toEqual([['a']]);
    expect(notes).toEqual([FULL, FULL]);
  });

  it('Original during the wait ends it, and the text is asked again once translation is back on', async () => {
    let on = true;
    mockCloud.mockRejectedValueOnce(lost());
    const { tr, notes } = make('hybrid', () => on);
    await tr.resolveSource(pg());
    await tr.translate(['a'], 'de', 'en', ['article']);
    void tr.refine!(['a'], 'de', 'en', ['article']);
    await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS / 2);
    on = false;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(calls()).toEqual([['a']]);
    expect(notes).toEqual([FULL]);
    on = true;
    const out = tr.refine!(['a'], 'de', 'en', ['article']);
    await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS);
    expect(await out).toEqual(['C:a']);
  });

  it('both asks share one time limit: a first answer lost late leaves the second only the rest', async () => {
    mockCloud.mockImplementation((_t: string[], _s: string, _g: string, o: { signal: AbortSignal }) =>
      new Promise((_, no) => o.signal.addEventListener('abort', () => no(lost()))));
    const { tr } = make();
    await tr.resolveSource(pg());
    // More calls than run at once: the last of them time out in a second round, at twice CLOUD_CALL_MS.
    const many = Array.from({ length: CLOUD_CALLS_AT_ONCE + 1 }, (_, i) => String(i).repeat(1900));
    const as = many.map(() => 'article' as const);
    await tr.translate(many, 'de', 'en', as);
    let out: unknown;
    void tr.refine!(many, 'de', 'en', as).then((r) => (out = r));
    await jest.advanceTimersByTimeAsync(2 * CLOUD_CALL_MS + SECOND_ASK_WAIT_MS + 100);
    expect(mockCloud.mock.calls.length).toBeGreaterThan(many.length); // the second ask is out
    await jest.advanceTimersByTimeAsync(CLOUD_REPLY_MS - (2 * CLOUD_CALL_MS + SECOND_ASK_WAIT_MS + 100));
    expect(out).toEqual(many.map(() => null));
  });

  it('article text from the page cache counts as the cloud\'s on the chip', async () => {
    mockCloud.mockRejectedValue(lost());
    const { tr, notes } = make();
    const readOne = async (t: string) => {
      await tr.translate([t], 'de', 'en', ['article']);
      void tr.refine!([t], 'de', 'en', ['article']);
      await jest.advanceTimersByTimeAsync(SECOND_ASK_WAIT_MS);
    };
    await tr.resolveSource(pg());
    tr.onCached();
    await readOne('a');
    expect(notes).toEqual([FULL]);
    await tr.resolveSource(pg());
    await readOne('a');
    expect(notes.at(-1)).toEqual({ kind: 'phoneOnly', page: expect.any(Number) });
    tr.onCached();
    expect(notes.at(-1)).toEqual(FULL);
  });
});

// Attestation and the sign-in token take no signal: a call stuck there never saw the deadline.
it('a cloud call that ignores its signal still ends at the deadline', async () => {
  jest.useFakeTimers();
  try {
    mockCloud.mockImplementation(() => new Promise(() => {}));
    const { tr } = make();
    await tr.resolveSource(pg());
    await tr.translate(['a'], 'de', 'en', ['article']);
    let out: unknown;
    void tr.refine?.(['a'], 'de', 'en', ['article']).then((r) => (out = r));
    await jest.advanceTimersByTimeAsync(CLOUD_REPLY_MS);
    expect(out).toEqual([null]);
  } finally {
    jest.useRealTimers();
  }
});
