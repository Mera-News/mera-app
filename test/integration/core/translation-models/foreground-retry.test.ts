// A launch download that failed (offline) is asked again when the app comes back to the front, and
// the feed's text translates once it lands. The native module is the faked edge.
import { AppState, Platform } from 'react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(), fail: true };
jest.mock('expo-modules-core', () => ({
  __esModule: true,
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (n: string) =>
    n === 'MeraLangPacks'
      ? {
          mlkitLanguages: () => ['en', 'fr'],
          downloadedModels: async () => [...mockFake.have],
          async downloadModel(code: string) {
            if (mockFake.fail) throw new Error('offline');
            mockFake.have.add(code);
          },
          deleteModel: async () => undefined,
          mlkitTranslate: async (texts: string[], _s: string, target: string) => texts.map((t) => `${target}:${t}`),
          status: async () => 'installed',
          detect: async () => null,
        }
      : null,
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests, getRequiredModelsOnLaunch, useLanguageModels } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests, translateText } from '@/lib/translation-service';

let onChange: (s: string) => void = () => {};
beforeEach(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (s: string) => void) => {
    onChange = fn;
    return { remove: () => undefined };
  }) as never);
  platform.OS = 'ios';
  mockFake.have = new Set();
  mockFake.fail = true;
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  useAppLanguageStore.setState({ appLanguage: 'fr' });
});
afterEach(() => jest.restoreAllMocks());

const settle = () => new Promise((r) => setTimeout(r, 20));

it('asks for the missing models again on the next return to the front, then the feed translates', async () => {
  getRequiredModelsOnLaunch('fr');
  await settle();
  expect(useLanguageModels.getState().states.fr).toBe('missing');
  expect(await translateText('Hello', 'fr')).toBeNull();

  mockFake.fail = false;
  onChange('active');
  await settle();
  expect(mockFake.have).toEqual(new Set(['en', 'fr']));
  expect(await translateText('Hello', 'fr')).toBe('fr:Hello');
});
