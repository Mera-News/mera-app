// The first-launch loader draws a filled bar once the native module reports progress.
import { Platform } from 'react-native';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(), emit: (_c: string, _f: number) => {} };
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  mlkitLanguages: () => ['en', 'fr', 'nl'],
  downloadedModels: async () => [...mockFake.have],
  downloadModel: () => new Promise<void>(() => undefined),
  deleteModel: async () => undefined,
  langPackStatus: async () => 'installed',
  detectLanguage: async () => null,
  subscribeModelProgress: (cb: (c: string, f: number) => void) => {
    mockFake.emit = cb;
    return () => undefined;
  },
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
jest.mock('@/components/custom/auth/AuthAppearanceToggle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/translation-service', () => ({
  ...jest.requireActual('@/lib/translation-service'),
  // A probe downloads inside its own call, so it takes a while.
  probeTranslationLanguage: () => new Promise((r) => setTimeout(() => r('success'), 60_000)),
}));

import TranslationUnavailablePrompt from '@/components/custom/TranslationUnavailablePrompt';
import LanguageStage from '@/components/custom/auth/first-launch/LanguageStage';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { initI18nEn } from '@/test/helpers';

const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeAll(initI18nEn);
beforeEach(() => {
  jest.useFakeTimers();
  platform.OS = 'ios';
  mockFake.have = new Set();
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  useAppLanguageStore.setState({ appLanguage: 'fr' });
});
afterEach(() => jest.useRealTimers());

it('the loader sweeps until a progress event, then fills and reports its value', async () => {
  await render(
    <>
      <TranslationUnavailablePrompt />
      <LanguageStage canUsePhone onContinue={() => undefined} starting={false} />
    </>,
  );
  await tick(1_000);
  expect(screen.queryByTestId('auth-language-loader-bar')).toBeNull();
  await act(async () => mockFake.emit('fr', 0.5));
  expect(screen.getByTestId('auth-language-loader-bar', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId('auth-language-loader').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 25 });
});
