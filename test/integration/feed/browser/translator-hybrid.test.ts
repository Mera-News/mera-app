// Hybrid page translation at the translator seam: ML Kit drafts first, the cloud sharpens body text.
// Faked at the edges: the phone's translator, the model store and the client's cloud call.
import { createPageTranslator, type TranslatorNote } from '@/lib/browser/translator';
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

const make = (mode: 'hybrid' | 'device' = 'hybrid') => {
  const notes: TranslatorNote[] = [];
  const tr = createPageTranslator({ target: 'en', appLanguage: 'en', enabled: true, mode, onNote: (n) => notes.push(n) });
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
  it('drafts every node on the phone: body text as a draft, the rest final, and the cloud sees none of it', async () => {
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual([{ draft: 'M:h' }, { draft: 'M:a' }, 'M:o']);
    expect(mockCloud).not.toHaveBeenCalled();
    expect(tr.cacheTag).toBe('hybrid');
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

  it('a cloud failure while sharpening keeps the drafts and says nothing', async () => {
    const { tr, notes } = make();
    await tr.resolveSource(pg());
    await tr.translate(texts, 'de', 'en', roles);
    mockCloud.mockRejectedValue(new Error('offline'));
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

  it('a body node the phone missed goes to the cloud as final; an other node it missed stays original', async () => {
    ml.mockImplementation(async (t: string[]) => t.map((x) => (x === 'h' || x === 'o' ? null : `M:${x}`)));
    const { tr } = make();
    await tr.resolveSource(pg());
    expect(await tr.translate(texts, 'de', 'en', roles)).toEqual(['C:h', { draft: 'M:a' }, null]);
    expect(mockCloud.mock.calls.flatMap((c) => c[0])).toEqual(['h']);
  });

  it('an unsupported pair goes to the cloud as final, other text included', async () => {
    (detectLanguage as jest.Mock).mockResolvedValue('xx');
    const { tr } = make();
    await tr.resolveSource(pg('xx'));
    expect(await tr.translate(texts, 'xx', 'en', roles)).toEqual(['C:h', 'C:a', 'C:o']);
    expect(ml).not.toHaveBeenCalled();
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
});
