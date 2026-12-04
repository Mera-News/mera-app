// First launch on iOS with the phone set to French: the language list's startup check waits on the
// ML Kit models the launch download fetches. A slow download shows the loader; a failed one hands the
// reader a retry, never a list locked for good. The native module is the faked edge.
import { Platform } from 'react-native';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(), downloadMs: 60_000, failDownload: false };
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
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('expo-router', () => ({ usePathname: () => '/login' }));
jest.mock('@/components/ui/toast', () => ({
  useToast: () => ({ show: jest.fn(), close: jest.fn(), isActive: () => false }),
  useIsToastFront: () => true,
}));
jest.mock('@/components/custom/toast/IndeterminateBar', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/auth/AuthAppearanceToggle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/translation-service', () => ({
  ...jest.requireActual('@/lib/translation-service'),
  // A probe downloads inside its own call, so it takes a while.
  probeTranslationLanguage: () => new Promise((r) => setTimeout(() => r('success'), 60_000)),
}));

import LanguageStage from '@/components/custom/auth/first-launch/LanguageStage';
import TranslationUnavailablePrompt from '@/components/custom/TranslationUnavailablePrompt';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { initI18nEn } from '@/test/helpers';

const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const mount = () =>
  render(
    <>
      <TranslationUnavailablePrompt />
      <LanguageStage canUsePhone onContinue={() => undefined} starting={false} />
    </>,
  );

beforeAll(initI18nEn);
beforeEach(() => {
  jest.useFakeTimers();
  platform.OS = 'ios';
  mockFake.have = new Set();
  mockFake.downloadMs = 60_000;
  mockFake.failDownload = false;
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  useAppLanguageStore.setState({ appLanguage: 'fr' });
});
afterEach(() => jest.useRealTimers());

it('a slow startup download shows the loader, then the list opens to Continue', async () => {
  await mount();
  await tick(1_000);
  expect(screen.getByTestId('auth-language-loader')).toBeTruthy();
  await tick(150_000);
  expect(screen.queryByTestId('auth-language-loader')).toBeNull();
  expect(mockFake.have).toEqual(new Set(['en', 'fr']));
});

it('a failed startup download unlocks the list and offers a retry that downloads again', async () => {
  mockFake.failDownload = true;
  mockFake.downloadMs = 10;
  await mount();
  await tick(5_000);
  expect(screen.getByTestId('auth-language-retry')).toBeTruthy();
  expect(screen.queryByTestId('auth-language-loader')).toBeNull();

  mockFake.failDownload = false;
  await fireEvent.press(screen.getByTestId('auth-language-retry'));
  await tick(5_000);
  expect(mockFake.have).toEqual(new Set(['en', 'fr']));
  expect(screen.queryByTestId('auth-language-retry')).toBeNull();
});

it('after a failed startup download, picking another language shows its loader, not the old retry', async () => {
  mockFake.failDownload = true;
  mockFake.downloadMs = 10;
  await mount();
  await tick(5_000);
  expect(screen.getByTestId('auth-language-retry')).toBeTruthy();

  mockFake.failDownload = false;
  mockFake.downloadMs = 60_000;
  await fireEvent.press(screen.getByTestId('auth-language-nl'));
  await tick(1_000);
  expect(screen.queryByTestId('auth-language-retry')).toBeNull();
  expect(screen.getByTestId('auth-language-loader')).toBeTruthy();
});
