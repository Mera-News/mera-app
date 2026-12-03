// A reader updating to the ML Kit build starts with neither English nor their own model on the phone.
// The launch re-verify must not hold a 60 MB download inside its 20s call: no block, no failed glyph,
// and the first feed text translates once the download lands. The native module is the faked edge.
import { Platform } from 'react-native';
import React from 'react';
import { act, render } from '@testing-library/react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(), downloadMs: 60_000, failDownload: false, translateCalls: 0 };
jest.mock('expo-modules-core', () => ({
  __esModule: true,
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (n: string) =>
    n === 'MeraLangPacks'
      ? {
          mlkitLanguages: () => ['en', 'fr', 'nl'],
          downloadedModels: async () => [...mockFake.have],
          async downloadModel(code: string) {
            await new Promise((r) => setTimeout(r, mockFake.downloadMs));
            if (mockFake.failDownload) throw new Error('offline');
            mockFake.have.add(code);
          },
          deleteModel: async () => undefined,
          async mlkitTranslate(texts: string[], _s: string, target: string) {
            mockFake.translateCalls++;
            return texts.map((t) => `${target}:${t}`);
          },
          status: async () => 'installed',
          detect: async () => null,
        }
      : null,
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('expo-router', () => ({ usePathname: () => '/logged-in' }));
jest.mock('@/components/ui/toast', () => ({
  useToast: () => ({ show: jest.fn(), close: jest.fn(), isActive: () => false }),
  useIsToastFront: () => true,
}));

import TranslationUnavailablePrompt from '@/components/custom/TranslationUnavailablePrompt';
import { markDeviceVerifiedLanguage } from '@/lib/translation-device-verified';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests, getRequiredModelsOnLaunch, useLanguageModels } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests, isTranslationBlocked, translateText } from '@/lib/translation-service';

const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  platform.OS = 'ios';
  mockFake.have = new Set();
  mockFake.downloadMs = 60_000;
  mockFake.failDownload = false;
  mockFake.translateCalls = 0;
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  useAppLanguageStore.setState({ appLanguage: 'fr' });
  markDeviceVerifiedLanguage('fr'); // translated under Apple before this update
});
afterEach(() => jest.useRealTimers());

it('keeps the download out of the 20s launch verify: no block, then the first text translates', async () => {
  getRequiredModelsOnLaunch('fr');
  await render(<TranslationUnavailablePrompt />);
  await tick(45_000); // past the 20s verify window, the download still running

  expect(isTranslationBlocked('fr')).toBe(false);
  expect(useLanguageModels.getState().states.fr).toBe('getting');
  // A feed text asked now is skipped: no native call, English stays, nothing is charged.
  const early = translateText('Hello', 'fr');
  await tick(0);
  expect(await early).toBeNull();
  expect(mockFake.translateCalls).toBe(0);

  await tick(120_000); // en and fr land, one at a time
  expect(mockFake.have).toEqual(new Set(['en', 'fr']));
  expect(isTranslationBlocked('fr')).toBe(false);
  const later = translateText('Hello', 'fr');
  await tick(0);
  expect(await later).toBe('fr:Hello');
});

it('a download that fails is dropped: still no block for a language the phone verified before', async () => {
  mockFake.failDownload = true;
  mockFake.downloadMs = 10;
  getRequiredModelsOnLaunch('fr');
  await render(<TranslationUnavailablePrompt />);
  await tick(5_000);
  expect(isTranslationBlocked('fr')).toBe(false);
  expect(useLanguageModels.getState().states.fr).toBe('missing');
});
