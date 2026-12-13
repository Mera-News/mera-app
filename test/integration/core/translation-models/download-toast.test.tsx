// The language download toast: one card under one id for every ML Kit model download. The mockFake sits at
// the native module edge (lang-packs) and at expo-notifications; the toast queue and the store are real.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import LanguageDownloadToast, { LANGUAGE_DOWNLOAD_TOAST_ID } from '@/components/custom/language-downloads/LanguageDownloadToast';
import { toastWidth } from '@/components/custom/toast/MeraToast';
import { __resetLanguageModelsForTests, getAllModels, getModel, getModels, useLanguageModels } from '@/lib/translation/language-models';
import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { close, resetToastQueue, useToastQueue } from '@/lib/toast/toast-queue';
import { initI18nEn, setAppState } from '@/test/helpers';
import { Dimensions } from 'react-native';

jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

const mockFake = {
  languages: ['de', 'en', 'fr', 'nl'],
  have: new Set<string>(),
  gates: new Map<string, { ok: () => void; fail: () => void }>(),
};
jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  mlkitLanguages: () => mockFake.languages,
  downloadedModels: async () => [...mockFake.have],
  downloadModel: (code: string) =>
    new Promise<void>((resolve, reject) => {
      mockFake.gates.set(code, {
        ok: () => (mockFake.have.add(code), resolve()),
        fail: () => reject(new Error('offline')),
      });
    }),
  deleteModel: jest.fn(),
  langPackStatus: jest.fn(),
  detectLanguage: jest.fn(async () => null),
}));

const notifications = jest.requireMock('expo-notifications') as { scheduleNotificationAsync: jest.Mock; getPermissionsAsync: jest.Mock };

/** Renders whatever card is at the front of the deck. */
const Front = () => {
  const entry = useToastQueue((s) => s.entries[0]);
  return entry ? <>{entry.render({ id: entry.id })}</> : null;
};
const painted: boolean[] = [];
const Watch = () => {
  const entries = useToastQueue((s) => s.entries);
  painted.push(entries.some((e) => e.id === LANGUAGE_DOWNLOAD_TOAST_ID));
  return null;
};
const mount = () =>
  render(
    <>
      <LanguageDownloadToast />
      <Watch />
      <Front />
    </>,
  );
const toast = () => useToastQueue.getState().entries.find((e) => e.id === LANGUAGE_DOWNLOAD_TOAST_ID);
const finish = async (code: string) => {
  await waitFor(() => expect(mockFake.gates.has(code)).toBe(true));
  await act(async () => {
    mockFake.gates.get(code)?.ok();
    mockFake.gates.delete(code);
  });
};
const fail = async (code: string) => {
  await waitFor(() => expect(mockFake.gates.has(code)).toBe(true));
  await act(async () => {
    mockFake.gates.get(code)?.fail();
    mockFake.gates.delete(code);
  });
};
// The app language here is English: the toast names the language in it, never the endonym.
const name = (c: string) => getLocalizedLanguageName(c, 'en') ?? c;
const fillWidth = () => screen.getByTestId('language-downloads-progress-fill', { includeHiddenElements: true }).props.style.width as number;

beforeAll(initI18nEn);
beforeEach(() => {
  mockFake.have = new Set(['en']);
  mockFake.gates.clear();
  __resetLanguageModelsForTests();
  resetToastQueue();
  setAppState('active');
  notifications.scheduleNotificationAsync.mockClear();
  notifications.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
});

describe('a single download', () => {
  it('names the language on the sweeping bar, then says it is ready and goes by itself', async () => {
    await mount();
    await act(async () => void getModel('de'));
    expect(await screen.findByText('Getting German')).toBeTruthy();
    expect(screen.getByTestId('language-downloads-progress-segment', { includeHiddenElements: true })).toBeTruthy();
    await finish('de');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
    expect(toast()?.duration).toBe(2000);
    expect(useToastQueue.getState().entries).toHaveLength(1);
  });

  it('never names English beside the language it pivots', async () => {
    mockFake.have = new Set();
    await mount();
    await act(async () => void getModels(['de']));
    expect(await screen.findByText(`Getting ${name('de')}`)).toBeTruthy();
    await finish('de');
    await waitFor(() => expect(mockFake.gates.has('en')).toBe(true));
    expect(screen.getByText(`Getting ${name('de')}`)).toBeTruthy();
    await finish('en');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
  });

  it('names English when it is the only model fetched', async () => {
    mockFake.have = new Set();
    await mount();
    await act(async () => void getModel('en'));
    expect(await screen.findByText(`Getting ${name('en')}`)).toBeTruthy();
    await finish('en');
    expect(await screen.findByText(`${name('en')} is ready`)).toBeTruthy();
  });

  it('shows the failure with one Try again that downloads it again', async () => {
    await mount();
    await act(async () => void getModel('de'));
    await fail('de');
    expect(await screen.findByText(`${name('de')} didn't download`)).toBeTruthy();
    expect(toast()?.duration).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('language-downloads-retry')));
    expect(await screen.findByText(`Getting ${name('de')}`)).toBeTruthy();
    await finish('de');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
  });

  it.each([['ok', finish], ['fail', fail]] as const)('keeps one card in the queue from getting to the outcome (%s)', async (_n, end) => {
    await mount();
    // What a deck would paint: one reading per committed render, not per store write.
    await act(async () => void getModel('de'));
    await screen.findByText(`Getting ${name('de')}`);
    painted.length = 0;
    await end('de');
    await screen.findByText(/is ready|didn't download/);
    expect(painted.length).toBeGreaterThan(0);
    expect(painted.every(Boolean)).toBe(true);
  });

  it('Try again fetches every model that failed, English included', async () => {
    mockFake.have = new Set();
    await mount();
    await act(async () => void getModels(['de']));
    await fail('de');
    await fail('en');
    await screen.findByText(`${name('de')} didn't download`);
    await act(async () => fireEvent.press(screen.getByTestId('language-downloads-retry')));
    await finish('de');
    await finish('en');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
    expect(useLanguageModels.getState().states.en).toBe('onPhone');
  });

  it('counts the iOS inactive state as present: the ready card still shows', async () => {
    await mount();
    await act(async () => void getModel('de'));
    await screen.findByText(`Getting ${name('de')}`);
    await act(async () => void setAppState('inactive'));
    await finish('de');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
  });

  it('keeps downloading when the card is swiped away', async () => {
    await mount();
    await act(async () => void getModel('de'));
    await screen.findByText(`Getting ${name('de')}`);
    await act(async () => void close(LANGUAGE_DOWNLOAD_TOAST_ID));
    expect(toast()).toBeUndefined();
    await finish('de');
    expect(useLanguageModels.getState().states.de).toBe('onPhone');
    expect(await screen.findByText(`${name('de')} is ready`)).toBeTruthy();
  });
});

describe('Download all', () => {
  const start = async () => {
    await mount();
    await act(async () => void getAllModels());
    await screen.findByText('Getting languages · 0/3');
  };

  it('counts on a filling bar, then says all are ready', async () => {
    await start();
    expect(fillWidth()).toBe(0);
    const track = toastWidth(Dimensions.get('window').width) - 2;
    await finish('de');
    expect(await screen.findByText('Getting languages · 1/3')).toBeTruthy();
    expect(fillWidth()).toBe(Math.round(track / 3));
    await finish('fr');
    await finish('nl');
    expect(await screen.findByText('All languages are ready')).toBeTruthy();
    expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('keeps the count when a single download is asked for during it', async () => {
    await start();
    await act(async () => void getModel('nl', { urgent: true }));
    await finish('de');
    expect(await screen.findByText('Getting languages · 1/3')).toBeTruthy();
  });

  it('comes back after a swipe at the next count', async () => {
    await start();
    await act(async () => void close(LANGUAGE_DOWNLOAD_TOAST_ID));
    await finish('de');
    expect(await screen.findByText('Getting languages · 1/3')).toBeTruthy();
  });

  it('names the language that failed and resumes the bulk on Try again', async () => {
    await start();
    await finish('de');
    await fail('fr');
    await finish('nl');
    expect(await screen.findByText(`${name('fr')} didn't download`)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('language-downloads-retry')));
    expect(await screen.findByText('Getting languages · 0/1')).toBeTruthy();
    await finish('fr');
    expect(await screen.findByText('All languages are ready')).toBeTruthy();
  });

  it('posts one local notification when it ends while the app is away, and no toast on the return', async () => {
    await mount();
    await act(async () => void getAllModels());
    await screen.findByText('Getting languages · 0/3');
    await act(async () => void setAppState('background'));
    await finish('de');
    await finish('fr');
    await finish('nl');
    await waitFor(() => expect(notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1));
    expect(notifications.scheduleNotificationAsync.mock.calls[0][0].content).toMatchObject({ title: 'All languages are ready' });
    expect(notifications.scheduleNotificationAsync.mock.calls[0][0].content.body).toBeUndefined();
    await act(async () => void setAppState('active'));
    expect(toast()).toBeUndefined();
  });

  it('shows the ready toast on the return when notifications are not allowed', async () => {
    notifications.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await mount();
    await act(async () => void getAllModels());
    await screen.findByText('Getting languages · 0/3');
    await act(async () => void setAppState('background'));
    await finish('de');
    await finish('fr');
    await finish('nl');
    await waitFor(() => expect(notifications.getPermissionsAsync).toHaveBeenCalled());
    expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    await act(async () => void setAppState('active'));
    expect(await screen.findByText('All languages are ready')).toBeTruthy();
  });
});
