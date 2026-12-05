// First launch: tapping a language whose ML Kit model must be downloaded shows the loader in place of the
// prompt, no Continue and no download toast; once the download ends Continue appears. Faked at the native edge.
import { Platform } from 'react-native';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(['en']), gates: new Map<string, () => void>() };
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  mlkitLanguages: () => ['en', 'fr', 'nl'],
  downloadedModels: async () => [...mockFake.have],
  downloadModel: (code: string) =>
    new Promise<void>((resolve) => {
      mockFake.gates.set(code, () => (mockFake.have.add(code), resolve()));
    }),
  deleteModel: jest.fn(),
  langPackStatus: jest.fn(),
  mlkitTranslate: async (texts: string[]) => texts,
  detectLanguage: jest.fn(async () => null),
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

import LanguageStage from '@/components/custom/auth/first-launch/LanguageStage';
import LanguageDownloadToast, { LANGUAGE_DOWNLOAD_TOAST_ID } from '@/components/custom/language-downloads/LanguageDownloadToast';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { initI18nEn } from '@/test/helpers';

const toast = () => useToastQueue.getState().entries.find((e) => e.id === LANGUAGE_DOWNLOAD_TOAST_ID);

beforeAll(initI18nEn);
beforeEach(() => {
  jest.useFakeTimers();
  platform.OS = 'ios';
  mockFake.have = new Set(['en']);
  mockFake.gates.clear();
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  resetToastQueue();
  useAppLanguageStore.setState({ appLanguage: 'en' });
});

afterEach(() => jest.useRealTimers());
const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

it('a picked language that downloads shows the loader and no toast or Continue, then Continue when it lands', async () => {
  await render(
    <>
      <LanguageDownloadToast />
      <LanguageStage canUsePhone onContinue={() => undefined} starting={false} />
    </>,
  );
  await tick(1_000);
  await fireEvent.press(screen.getByTestId('auth-language-fr'));
  await tick(1_000);
  expect(screen.getByTestId('auth-language-loader')).toBeTruthy();
  expect(screen.queryByTestId('auth-language-continue')).toBeNull();
  expect(toast()).toBeUndefined();

  await act(async () => {
    mockFake.gates.get('fr')?.();
    mockFake.gates.get('en')?.();
  });
  for (let i = 0; i < 5; i++) await tick(1_000);
  expect(screen.getByTestId('auth-language-continue')).toBeTruthy();
  expect(screen.queryByTestId('auth-language-loader')).toBeNull();
  expect(toast()).toBeUndefined();
});
