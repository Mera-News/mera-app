// A language switch that ends without committing leaves the download toast in the language the reader is in.
// Settings on iOS with the app in Hindi; the ML Kit native module is the only fake.
import { Platform } from 'react-native';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

const platform = Platform as { OS: string };
const mockFake = { have: new Set<string>(['en']), gates: new Map<string, { ok: () => void; fail: () => void }>() };
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  mlkitLanguages: () => ['en', 'hi', 'es'],
  downloadedModels: async () => [...mockFake.have],
  downloadModel: (code: string) =>
    new Promise<void>((resolve, reject) => {
      mockFake.gates.set(code, { ok: () => (mockFake.have.add(code), resolve()), fail: () => reject(new Error('offline')) });
    }),
  deleteModel: jest.fn(),
  langPackStatus: jest.fn(),
  detectLanguage: jest.fn(async () => null),
  mlkitTranslate: async (texts: string[]) => texts,
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));

import LanguageSettingsScreen from '@/components/custom/config-mera/LanguageSettingsScreen';
import LanguageDownloadToast from '@/components/custom/language-downloads/LanguageDownloadToast';
import i18n from '@/lib/i18n';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { __resetLanguageModelsForTests } from '@/lib/translation/language-models';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { initI18nEn, useFakeClock } from '@/test/helpers';

const Front = () => {
  const entry = useToastQueue((s) => s.entries[0]);
  return entry ? <>{entry.render({ id: entry.id })}</> : null;
};
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
// Spanish named in the toast's own language, never as its endonym.
const esIn = (lng: string) => getLocalizedLanguageName('es', lng) ?? 'es';
const mount = () =>
  render(
    <>
      <LanguageDownloadToast />
      <Front />
      <LanguageSettingsScreen onBack={jest.fn()} />
    </>,
  );

beforeAll(initI18nEn);
beforeEach(async () => {
  useFakeClock('2026-12-03T10:00:00Z');
  platform.OS = 'ios';
  mockFake.have = new Set(['en']);
  mockFake.gates.clear();
  resetToastQueue();
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  useAppLanguageStore.setState({ appLanguage: 'hi' });
  await i18n.changeLanguage('hi');
});

it('a cancelled switch leaves the progress toast in the language the reader is in', async () => {
  await mount();
  await fireEvent.press(screen.getByTestId('language-option-es'));
  await act(flush);
  expect(screen.getByText(i18n.t('languageDownloads.getting', { language: esIn('es'), lng: 'es' }))).toBeTruthy();

  await fireEvent.press(screen.getByTestId('language-switch-cancel'));
  await act(flush);
  expect(useAppLanguageStore.getState().appLanguage).toBe('hi');
  expect(screen.getByText(i18n.t('languageDownloads.getting', { language: esIn('hi'), lng: 'hi' }))).toBeTruthy();
});

it('a failed switch shows the failure card and Try again in the language the reader is in', async () => {
  await mount();
  await fireEvent.press(screen.getByTestId('language-option-es'));
  await act(flush);
  await act(async () => {
    mockFake.gates.get('es')?.fail();
    await flush();
  });
  expect(useAppLanguageStore.getState().appLanguage).toBe('hi');
  expect(screen.getByText(i18n.t('languageDownloads.failed', { language: esIn('hi'), lng: 'hi' }))).toBeTruthy();
  expect(screen.getByText(i18n.t('browser.state.retry', { lng: 'hi' }))).toBeTruthy();
});
