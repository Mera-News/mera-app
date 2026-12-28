// The page translator: which language a page is in, and why a page is left alone.
import { Platform } from 'react-native';
import { CLOUD_CALL_CHARS, CLOUD_SINGLE_CHARS, CLOUD_CALL_MS, CLOUD_CALLS_AT_ONCE, CLOUD_NODES_PER_PAGE, CLOUD_REPLY_MS, createPageTranslator, endPageTranslation, type TranslatorNote } from '@/lib/browser/translator';
import { langPackStatus, detectLanguage } from '@/lib/lang-packs';
import { translatePageBatch } from '@/lib/translation-service';

jest.mock('@/lib/lang-packs', () => ({ langPackStatus: jest.fn(), detectLanguage: jest.fn(), mlkitLanguages: () => [], downloadedModels: async () => [] }));
jest.mock('@/lib/translation-service', () => ({ bumpPageEpoch: jest.fn(() => 7), translatePageBatch: jest.fn(async (t: string[]) => t.map((x) => `T:${x}`)) }));

const status = langPackStatus as jest.Mock;
const detect = detectLanguage as jest.Mock;
const page = (o: Partial<{ url: string; declaredLanguage: string | null; sample: string }> = {}) => ({
  url: 'https://pub.com/article', declaredLanguage: null, sample: 'hallo', ...o,
});

const make = (o: { sourceHint?: string | null; articleUrl?: string } = {}) => {
  const notes: TranslatorNote[] = [];
  const tr = createPageTranslator({ target: 'en', appLanguage: 'en', enabled: true, articleUrl: 'https://pub.com/article', onNote: (n) => notes.push(n), ...o });
  return { tr, notes };
};

beforeEach(() => {
  status.mockResolvedValue('installed');
  detect.mockResolvedValue('de');
});

describe('resolveSource', () => {
  it('trusts the article language on the article\'s own page', async () => {
    expect(await make({ sourceHint: 'fr' }).tr.resolveSource(page({ declaredLanguage: 'de' }))).toBe('fr');
  });

  // prahaar.in sends a phone to /amp/, and its Marathi article was left alone as Hindi (owner's phone).
  it.each(['https://www.pub.com/article/amp/', 'https://pub.com/article/', 'https://m.pub.com/article?utm=1', 'https://amp.pub.com/article'])(
    'knows the article on the copy a site sends phones to: %s',
    async (url) => {
      detect.mockResolvedValue('hi');
      expect(await make({ sourceHint: 'mr' }).tr.resolveSource(page({ url }))).toBe('mr');
      expect(await make({ sourceHint: 'mr' }).tr.resolveSource(page({ url: 'https://pub.com/amplifier' }))).toBe('hi');
    },
  );

  it('between two languages the detector mixes up, the declared one decides', async () => {
    const { tr } = make();
    detect.mockResolvedValue('hi');
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other', declaredLanguage: 'mr-IN' }))).toBe('mr');
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other', declaredLanguage: 'en' }))).toBe('hi');
  });

  it('detects the language on any other page, and falls back to the declared one only when detection cannot say', async () => {
    const { tr } = make({ sourceHint: 'fr' });
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other' }))).toBe('de');
    detect.mockResolvedValue(null);
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other', declaredLanguage: 'es-MX' }))).toBe('es');
  });

  // A Marathi site whose template declares <html lang="en"> (m.tarunbharat.com) was skipped as English.
  it('does not trust a declared language the page text contradicts', async () => {
    detect.mockResolvedValue('mr');
    const sample = 'Breaking गोवा-महाराष्ट्र प्रवासाला आधुनिक बससेवेची जोड Tarun Bharat Portal NEXT Advertisement';
    expect(await make().tr.resolveSource(page({ url: 'https://m.pub.com/x', declaredLanguage: 'en', sample }))).toBe('mr');
    expect(detect).toHaveBeenCalledWith(sample);
  });

  it('leaves a page already in the app language alone, silently', async () => {
    detect.mockResolvedValue(null);
    const { tr, notes } = make();
    expect(await tr.resolveSource(page({ declaredLanguage: 'en-GB' }))).toBe('en'); // the module skips it, and needs the source for the chip
    expect(notes).toEqual([]);
  });

  it('says the pack is missing when it is downloadable, and does not translate', async () => {
    status.mockResolvedValue('downloadable');
    const { tr, notes } = make();
    expect(await tr.resolveSource(page({ declaredLanguage: 'de' }))).toBeNull();
    expect(notes).toEqual([{ kind: 'packMissing', source: 'de', target: 'en' }]);
  });

  it('says it cannot translate when the pair is unsupported or the language is unknown', async () => {
    status.mockResolvedValue('unsupported');
    const a = make();
    expect(await a.tr.resolveSource(page({ declaredLanguage: 'de' }))).toBeNull();
    expect(a.notes).toEqual([{ kind: 'cannotTranslate', source: 'de' }]);
    detect.mockResolvedValue(null);
    const b = make();
    expect(await b.tr.resolveSource(page())).toBeNull();
    expect(b.notes).toEqual([{ kind: 'cannotTranslate' }]);
  });

  it('translates with the epoch of the current page', async () => {
    const { tr } = make();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    expect(await tr.translate(['a'], 'de', 'en', [])).toEqual(['T:a']);
    expect(translatePageBatch).toHaveBeenCalledWith(['a'], 'de', 'en', { epoch: 7, mlkit: false });
  });

  it('asks the pack gate with bare codes on Android, so zh-Hans is not "unsupported"', async () => {
    detect.mockResolvedValue(null);
    const was = Platform.OS;
    (Platform as { OS: string }).OS = 'android';
    try {
      const tr = createPageTranslator({ target: 'zh-Hant', appLanguage: 'en', enabled: true, onNote: () => {} });
      expect(await tr.resolveSource(page({ declaredLanguage: 'fr' }))).toBe('fr');
      expect(status).toHaveBeenLastCalledWith('fr', 'zh');
      const en = createPageTranslator({ target: 'en', appLanguage: 'en', enabled: true, onNote: () => {} });
      await en.resolveSource(page({ declaredLanguage: 'zh-Hans' }));
      expect(status).toHaveBeenLastCalledWith('zh', 'en');
    } finally {
      (Platform as { OS: string }).OS = was;
    }
  });
});

// Cloud mode: page text goes to Private cloud through the client's translatePageCloud (the network edge, faked).
const mockCloud = jest.fn();
const mockCloudAllowed = jest.fn(async () => true);
jest.mock('@/lib/llm/translate-page', () => ({ TRANSLATE_MAX_ITEMS: 40, TRANSLATE_MAX_CHARS: 4000, translatePageCloud: (...a: unknown[]) => mockCloud(...a) }));
jest.mock('@/lib/llm/on-device-gate', () => ({ cloudAllowed: () => mockCloudAllowed() }));

class FakeCloudError extends Error {
  constructor(public reason: 'failed' | 'offline' | 'busy') {
    super(reason);
    this.name = 'CloudTranslateError';
  }
}

describe('cloud mode', () => {
  const cloud = (o: { mode?: 'hybrid' | 'device' } = {}) => {
    const notes: TranslatorNote[] = [];
    const engines: string[] = []; // where each page went, kept apart from the notes the reader sees
    const tr = createPageTranslator({ target: 'en', appLanguage: 'en', enabled: true, mode: 'hybrid', onNote: (n) => (n.kind === 'engine' ? engines.push(n.engine) : notes.push(n)), ...o });
    return { tr, notes, engines };
  };

  beforeEach(() => {
    mockCloud.mockReset();
    mockCloudAllowed.mockResolvedValue(true);
    (translatePageBatch as jest.Mock).mockClear();
    status.mockClear();
  });

  it('translates through the cloud with no pack check, sending only the texts and the pair', async () => {
    mockCloud.mockImplementation(async (t: string[]) => t.map((x) => `C:${x}`));
    const { tr, notes, engines } = cloud();
    expect(await tr.resolveSource(page({ url: 'https://pub.com/secret?token=1', declaredLanguage: 'de' }))).toBe('de');
    expect(engines).toEqual(['cloud']);
    expect(status).not.toHaveBeenCalled();
    expect(await tr.translate(['a', 'b'], 'de', 'en', [])).toEqual(['C:a', 'C:b']);
    expect(translatePageBatch).not.toHaveBeenCalled();
    // Owner rule: the request is the texts, the pair and an abort signal. No URL, title or sample.
    const [texts, src, tgt, opts] = mockCloud.mock.calls[0];
    expect([texts, src, tgt]).toEqual([['a', 'b'], 'de', 'en']);
    expect(Object.keys(opts)).toEqual(['signal']);
    expect(JSON.stringify(mockCloud.mock.calls)).not.toMatch(/pub\.com|hallo/);
    expect(notes).toEqual([]);
  });

  it('detects the language on the phone, never in the cloud', async () => {
    mockCloud.mockImplementation(async (t: string[]) => t);
    const { tr } = cloud();
    expect(await tr.resolveSource(page())).toBe('de');
    expect(detect).toHaveBeenCalledWith('hallo');
    expect(mockCloud).not.toHaveBeenCalled();
  });

  it('keeps nodes the cloud left null as the original, silently: one batch at 38 of 40 is not a failed page', async () => {
    const { tr, notes } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    const texts = Array.from({ length: 40 }, (_, i) => `n${i}`);
    mockCloud.mockResolvedValueOnce(texts.map((x, i) => (i < 2 ? null : `C:${x}`)));
    const out = await tr.translate(texts, 'de', 'en', []);
    expect(out.slice(0, 3)).toEqual([null, null, 'C:n2']);
    expect(notes).toEqual([]);
  });

  it('says the page did not translate once 60 nodes are in and more than a fifth came back null', async () => {
    const { tr, notes } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    // 100 nodes, 30 null: the line shows once the share is judged, and only once.
    mockCloud.mockImplementation(async (t: string[]) => t.map((x) => (Number(x.slice(1)) % 10 < 3 ? null : x)));
    for (let i = 0; i < 100; i += 20) await tr.translate(Array.from({ length: 20 }, (_, k) => `n${i + k}`), 'de', 'en', []);
    expect(notes).toEqual([{ kind: 'cloudFailed', reason: 'failed' }]);
  });

  it('a whole-batch failure throws (the module shows its error) with the reason said once', async () => {
    const { tr, notes } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    mockCloud.mockRejectedValueOnce(new FakeCloudError('offline'));
    await expect(tr.translate(['a'], 'de', 'en', [])).rejects.toThrow('offline');
    expect(notes).toEqual([{ kind: 'cloudFailed', reason: 'offline' }]);
  });

  it('stops calling for the rest of the page after two failed batches; a new page starts afresh', async () => {
    const { tr } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    mockCloud.mockRejectedValue(new FakeCloudError('busy'));
    await expect(tr.translate(['a'], 'de', 'en', [])).rejects.toThrow();
    await expect(tr.translate(['b'], 'de', 'en', [])).rejects.toThrow();
    expect(await tr.translate(['c', 'd'], 'de', 'en', [])).toEqual([null, null]);
    expect(mockCloud).toHaveBeenCalledTimes(2);
    await tr.resolveSource(page({ url: 'https://pub.com/next', declaredLanguage: 'de' }));
    mockCloud.mockResolvedValue(['e']);
    expect(await tr.translate(['e'], 'de', 'en', [])).toEqual(['e']);
    expect(mockCloud).toHaveBeenCalledTimes(3);
  });

  it('caps the cloud nodes per page', async () => {
    mockCloud.mockImplementation(async (t: string[]) => t);
    const { tr } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    const sent = () => mockCloud.mock.calls.reduce((n, c) => n + c[0].length, 0);
    for (let i = 0; i < CLOUD_NODES_PER_PAGE - 1; i += 40) await tr.translate(Array.from({ length: Math.min(40, CLOUD_NODES_PER_PAGE - 1 - i) }, (_, k) => `n${i + k}`), 'de', 'en', []);
    expect(await tr.translate(['last', 'over'], 'de', 'en', [])).toEqual(['last', null]);
    expect(mockCloud.mock.calls.at(-1)?.[0]).toEqual(['last']);
    const calls = mockCloud.mock.calls.length;
    expect(await tr.translate(['more'], 'de', 'en', [])).toEqual([null]);
    expect(mockCloud).toHaveBeenCalledTimes(calls);
    expect(sent()).toBe(CLOUD_NODES_PER_PAGE);
  });

  it('splits a walker batch into calls of CLOUD_CALL_CHARS or less, and keeps a lost part original', async () => {
    const { tr } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    const para = (c: string) => c.repeat(1500);
    mockCloud.mockImplementation(async (t: string[]) => {
      if (t[0] === para('b')) throw new FakeCloudError('failed');
      return t.map((x) => `C${x.length}`);
    });
    expect(await tr.translate([para('a'), para('a'), para('b'), para('c')], 'de', 'en', [])).toEqual(['C1500', 'C1500', null, 'C1500']);
    expect(mockCloud.mock.calls.map((c) => c[0].length)).toEqual([1, 1, 1, 1]);
    expect(CLOUD_CALL_CHARS).toBeLessThan(3000);
  });

  it('sends a batch up to CLOUD_SINGLE_CHARS as one call, and cuts a longer one into even pieces', async () => {
    const { tr } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    mockCloud.mockImplementation(async (t: string[]) => t.map((x) => `C${x.length}`));
    const short = Array.from({ length: 25 }, () => 'x'.repeat(100)); // 2,500 chars, 25 items
    await tr.translate(short, 'de', 'en', []);
    expect(mockCloud.mock.calls.map((c) => c[0].length)).toEqual([25]);
    mockCloud.mockClear();
    const long = Array.from({ length: 26 }, () => 'x'.repeat(100)); // 2,600 chars: two pieces of 1,300
    await tr.translate(long, 'de', 'en', []);
    expect(mockCloud.mock.calls.map((c) => c[0].length)).toEqual([13, 13]);
    expect(CLOUD_SINGLE_CHARS).toBe(2500);
  });

  it('closing the browser aborts a batch still out, which then answers nulls silently', async () => {
    let signal: AbortSignal | undefined;
    mockCloud.mockImplementation((_t: string[], _s: string, _g: string, o: { signal: AbortSignal }) => {
      signal = o.signal;
      return new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const { tr, notes } = cloud();
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    const out = tr.translate(['a'], 'de', 'en', []);
    await new Promise((r) => setTimeout(r, 0)); // the call starts once it has its place
    endPageTranslation();
    expect(signal?.aborted).toBe(true);
    expect(await out).toEqual([null]);
    expect(notes).toEqual([]);
  });

  it('a batch past its deadline is aborted and read as busy', async () => {
    jest.useFakeTimers();
    try {
      mockCloud.mockImplementation((_t: string[], _s: string, _g: string, o: { signal: AbortSignal }) => new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(new Error('aborted')))));
      const { tr, notes } = cloud();
      await tr.resolveSource(page({ declaredLanguage: 'de' }));
      const out = tr.translate(['a'], 'de', 'en', []);
      out.catch(() => undefined);
      await jest.advanceTimersByTimeAsync(CLOUD_CALL_MS);
      await expect(out).rejects.toThrow();
      expect(notes).toEqual([{ kind: 'cloudFailed', reason: 'busy' }]);
    } finally {
      jest.useRealTimers();
    }
  });

  // A split batch runs CLOUD_CALLS_AT_ONCE calls side by side per page, each on its own clock from its place.
  describe('a batch split into several calls', () => {
    const para = (c: string) => c.repeat(3000); // one per call
    const slow = (ms: number) =>
      mockCloud.mockImplementation(
        (t: string[], _s: string, _g: string, o: { signal: AbortSignal }) =>
          new Promise((resolve, reject) => {
            const id = setTimeout(() => resolve(t.map((x) => `C${x[0]}`)), ms);
            o.signal.addEventListener('abort', () => {
              clearTimeout(id);
              reject(new Error('aborted'));
            });
          }),
      );
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('runs three calls at once and starts the fourth when one ends', async () => {
      slow(15_000);
      const { tr, notes } = cloud();
      await tr.resolveSource(page({ declaredLanguage: 'de' }));
      const out = tr.translate([para('a'), para('b'), para('c'), para('d')], 'de', 'en', []);
      await jest.advanceTimersByTimeAsync(0);
      expect(CLOUD_CALLS_AT_ONCE).toBe(3);
      expect(mockCloud).toHaveBeenCalledTimes(3);
      await jest.advanceTimersByTimeAsync(15_000);
      expect(mockCloud).toHaveBeenCalledTimes(4);
      // The fourth waited 15 s for its place and still gets its own 20 s: it lands at 30 s.
      await jest.advanceTimersByTimeAsync(15_000);
      expect(await out).toEqual(['Ca', 'Cb', 'Cc', 'Cd']);
      expect(notes).toEqual([]);
      expect(CLOUD_CALL_MS).toBeLessThan(35_000); // under the translate lane's first-token deadline
    });

    it('shares the three places across batches, the earlier batch first', async () => {
      slow(15_000);
      const { tr } = cloud();
      await tr.resolveSource(page({ declaredLanguage: 'de' }));
      const first = tr.translate([para('a'), para('b')], 'de', 'en', []);
      const second = tr.translate([para('c'), para('d')], 'de', 'en', []);
      await jest.advanceTimersByTimeAsync(0);
      expect(mockCloud.mock.calls.map((c) => c[0][0][0])).toEqual(['a', 'b', 'c']);
      await jest.advanceTimersByTimeAsync(30_000);
      expect(await first).toEqual(['Ca', 'Cb']);
      expect(await second).toEqual(['Cc', 'Cd']);
    });

    it('answers at the 50 s cap with what is done and null for the rest', async () => {
      slow(15_000);
      const { tr } = cloud();
      await tr.resolveSource(page({ declaredLanguage: 'de' }));
      // Waves of three at 0, 15 and 30 s; the tenth starts at 45 s and is still out at 50 s.
      const out = tr.translate([...'abcdefghij'].map(para), 'de', 'en', []);
      await jest.advanceTimersByTimeAsync(CLOUD_REPLY_MS);
      expect(await out).toEqual([...'abcdefghi'].map((c) => `C${c}`).concat([null as unknown as string]));
      expect(mockCloud).toHaveBeenCalledTimes(10);
    });

    it('a page abort stops the calls out and those still waiting for a place', async () => {
      slow(15_000);
      const { tr, notes } = cloud();
      await tr.resolveSource(page({ declaredLanguage: 'de' }));
      const out = tr.translate(['a', 'b', 'c', 'd', 'e'].map(para), 'de', 'en', []);
      await jest.advanceTimersByTimeAsync(5_000);
      endPageTranslation();
      expect(await out).toEqual([null, null, null, null, null]);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(mockCloud).toHaveBeenCalledTimes(3);
      expect(notes).toEqual([]);
    });
  });

  it('"On this phone" processing uses the phone and never calls the cloud', async () => {
    mockCloudAllowed.mockResolvedValue(false);
    const { tr, engines } = cloud();
    expect(await tr.resolveSource(page({ declaredLanguage: 'de' }))).toBe('de');
    expect(engines).toEqual(['device']); // the chip shows the phone
    expect(status).toHaveBeenCalled();
    expect(await tr.translate(['a'], 'de', 'en', [])).toEqual(['T:a']);
    expect(mockCloud).not.toHaveBeenCalled();
  });

  it('device mode never asks the cloud', async () => {
    const { tr } = cloud({ mode: 'device' });
    await tr.resolveSource(page({ declaredLanguage: 'de' }));
    await tr.translate(['a'], 'de', 'en', []);
    expect(mockCloudAllowed).not.toHaveBeenCalled();
    expect(mockCloud).not.toHaveBeenCalled();
  });
});

// Every reader starts on Private cloud once (owner): an earlier build wrote 'device' for readers with a
// page language on the phone, so the marker moves everyone, then never touches the mode again.
describe('translation mode on hydrate', () => {
  const { useBrowserSettingsStore, BROWSER_TRANSLATION_DEFAULT_KEY } = require('@/lib/stores/browser-settings-store') as typeof import('@/lib/stores/browser-settings-store');
  const settings = require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');
  const hydrateWith = async (o: { stored: string; marker: string }) => {
    await settings.setSetting('browser_translation_mode', o.stored);
    await settings.setSetting(BROWSER_TRANSLATION_DEFAULT_KEY, o.marker);
    useBrowserSettingsStore.getState().reset();
    await useBrowserSettingsStore.getState().hydrate();
    return {
      mode: useBrowserSettingsStore.getState().translationMode,
      row: await settings.getSetting('browser_translation_mode'),
      marker: await settings.getSetting(BROWSER_TRANSLATION_DEFAULT_KEY),
    };
  };

  it('defaults to hybrid, and reset goes back to hybrid', () => {
    useBrowserSettingsStore.getState().reset();
    expect(useBrowserSettingsStore.getState().translationMode).toBe('hybrid');
  });

  it('moves a stored device with no marker to hybrid, and sets the marker', async () => {
    expect(await hydrateWith({ stored: 'device', marker: '' })).toEqual({ mode: 'hybrid', row: 'hybrid', marker: '1' });
  });

  it('keeps device once the marker is set: a later On this phone sticks', async () => {
    expect(await hydrateWith({ stored: 'device', marker: '1' })).toEqual({ mode: 'device', row: 'device', marker: '1' });
  });

  it('starts a never-set reader on hybrid', async () => {
    expect(await hydrateWith({ stored: '', marker: '' })).toEqual({ mode: 'hybrid', row: 'hybrid', marker: '1' });
  });
});
