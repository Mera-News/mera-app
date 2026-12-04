// Real progress from the native module's onModelProgress event: the toast and the first-launch loader
// draw a filled bar instead of the sweeping one, and a language just picked gets its toast in itself.
// The native module (lang-packs) is the faked edge; the store, queue and toast are real.
import { act, render, screen, waitFor } from '@testing-library/react-native';
import i18n from 'i18next';
import React from 'react';
import LanguageDownloadToast, { LANGUAGE_DOWNLOAD_TOAST_ID } from '@/components/custom/language-downloads/LanguageDownloadToast';
import { __resetLanguageModelsForTests, getAllModels, getModel, noteSwitchTarget } from '@/lib/translation/language-models';
import { getNativeLanguageName } from '@/lib/translation-service';
import { resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { initI18nEn } from '@/test/helpers';
import nl from '@/lib/locales/nl.json';

jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

const mockFake = {
  have: new Set<string>(),
  gates: new Map<string, () => void>(),
  emit: (_code: string, _fraction: number) => {},
};
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  mlkitLanguages: () => ['de', 'en', 'fr', 'nl'],
  downloadedModels: async () => [...mockFake.have],
  downloadModel: (code: string) =>
    new Promise<void>((resolve) => {
      mockFake.gates.set(code, () => (mockFake.have.add(code), resolve()));
    }),
  deleteModel: jest.fn(),
  langPackStatus: jest.fn(),
  detectLanguage: jest.fn(async () => null),
  subscribeModelProgress: (cb: (code: string, fraction: number) => void) => {
    mockFake.emit = cb;
    return () => undefined;
  },
}));

const Front = () => {
  const entry = useToastQueue((s) => s.entries[0]);
  return entry ? <>{entry.render({ id: entry.id })}</> : null;
};
const mount = () =>
  render(
    <>
      <LanguageDownloadToast />
      <Front />
    </>,
  );
const finish = async (code: string) => {
  await waitFor(() => expect(mockFake.gates.has(code)).toBe(true));
  await act(async () => {
    mockFake.gates.get(code)?.();
    mockFake.gates.delete(code);
  });
};
const fillWidth = () => screen.getByTestId('language-downloads-progress-fill', { includeHiddenElements: true }).props.style.width as number;
const name = (c: string) => getNativeLanguageName(c) ?? c;

beforeAll(initI18nEn);
beforeEach(async () => {
  mockFake.have = new Set(['en']);
  mockFake.gates.clear();
  __resetLanguageModelsForTests();
  resetToastQueue();
  await i18n.changeLanguage('en');
});
afterAll(() => i18n.changeLanguage('en'));

it('a progress event turns the sweeping bar into a filled one that follows the fraction', async () => {
  await mount();
  await act(async () => void getModel('de'));
  await screen.findByTestId('language-downloads-progress-segment', { includeHiddenElements: true });
  await act(async () => mockFake.emit('de', 0.5));
  const half = fillWidth();
  expect(half).toBeGreaterThan(0);
  await act(async () => mockFake.emit('de', 1));
  expect(fillWidth()).toBeGreaterThan(half);
  await finish('de');
});

it('Download all counts the model that is running', async () => {
  mockFake.have = new Set(['en', 'fr', 'nl']);
  await mount();
  await act(async () => void getAllModels());
  await waitFor(() => expect(mockFake.gates.has('de')).toBe(true));
  const empty = fillWidth();
  await act(async () => mockFake.emit('de', 0.5));
  expect(fillWidth()).toBeGreaterThan(empty);
  await finish('de');
});

it('a language just picked gets its toast in itself; a page download keeps the app language', async () => {
  await i18n.changeLanguage('hi');
  const hindi = i18n.t('languageDownloads.getting', { language: name('nl'), lng: 'hi' });
  await mount();
  await act(async () => {
    noteSwitchTarget('nl');
    void getModel('nl');
  });
  expect(await screen.findByText(nl.languageDownloads.getting.replace('{{language}}', name('nl')))).toBeTruthy();
  expect(screen.queryByText(hindi)).toBeNull();
  await finish('nl');
  expect(await screen.findByText(nl.languageDownloads.ready.replace('{{language}}', name('nl')))).toBeTruthy();
  expect(useToastQueue.getState().entries.find((e) => e.id === LANGUAGE_DOWNLOAD_TOAST_ID)).toBeTruthy();

  resetToastQueue();
  await act(async () => void getModel('de'));
  expect(await screen.findByText(i18n.t('languageDownloads.getting', { language: name('de'), lng: 'hi' }))).toBeTruthy();
  await finish('de');
});
