// Owner: with ML Kit the page-language panel lists every language ML Kit has, not only the app's 20,
// each named in itself. The native module is the faked edge.
jest.mock('expo-modules-core', () => ({
  __esModule: true,
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (n: string) =>
    n === 'MeraLangPacks'
      ? {
          mlkitLanguages: () => ['de', 'en', 'fr', 'hi', 'is', 'ka', 'pt', 'sw', 'zh'],
          downloadedModels: async () => ['en', 'de'],
          downloadModel: async () => undefined,
          deleteModel: async () => undefined,
          mlkitTranslate: async (texts: string[]) => texts,
          status: async () => 'installed',
          detect: async () => null,
        }
      : null,
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

import { pageLanguageOptions } from '@/lib/browser/language-options';
import { __resetLanguageModelsForTests } from '@/lib/translation/language-models';

beforeEach(() => __resetLanguageModelsForTests());

describe('page languages with ML Kit', () => {
  it('offers every ML Kit language but the page\'s own: the reader\'s first, then those on the phone', async () => {
    const options = await pageLanguageOptions('fr', 'en');
    expect(options.slice(0, 2)).toEqual([
      { code: 'en', native: 'English', installed: true },
      { code: 'de', native: 'Deutsch', installed: true },
    ]);
    expect(options.map((o) => o.code).sort()).toEqual(['de', 'en', 'hi', 'is', 'ka', 'pt', 'sw', 'zh-Hans']);
  });

  it('names languages outside the app\'s own in themselves, and Chinese as Simplified', async () => {
    const byCode = Object.fromEntries((await pageLanguageOptions('fr', 'en')).map((o) => [o.code, o.native]));
    expect(byCode).toMatchObject({ sw: 'Kiswahili', is: 'Íslenska', ka: 'ქართული', 'zh-Hans': '简体中文' });
    expect(byCode['zh-Hant']).toBeUndefined();
  });

  it('offers nothing for a page in a language ML Kit does not have', async () => {
    expect(await pageLanguageOptions('pa', 'en')).toEqual([]);
  });
});
