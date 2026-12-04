// The page translator: which language a page is in, and why a page is left alone.
import { Platform } from 'react-native';
import { createPageTranslator, type TranslatorNote } from '@/lib/browser/translator';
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

  it('uses the declared language on any other page, then detection', async () => {
    const { tr } = make({ sourceHint: 'fr' });
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other', declaredLanguage: 'es-MX' }))).toBe('es');
    expect(await tr.resolveSource(page({ url: 'https://pub.com/other' }))).toBe('de');
  });

  it('leaves a page already in the app language alone, silently', async () => {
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
    expect(await tr.translate(['a'], 'de', 'en')).toEqual(['T:a']);
    expect(translatePageBatch).toHaveBeenCalledWith(['a'], 'de', 'en', { epoch: 7, mlkit: false });
  });

  it('asks the pack gate with bare codes on Android, so zh-Hans is not "unsupported"', async () => {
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
