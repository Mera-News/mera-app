// ML Kit language models: automatic download for a page, Download all and its resume, required
// models, the Apple path for Traditional Chinese on iOS, and the feed's source language.
// The fake sits at the native module edge (MeraLangPacks); expo-translate-text is the setup's.
import { Platform } from 'react-native';

const platform = Platform as { OS: string };

const fake = {
  languages: ['ar', 'de', 'el', 'en', 'fr', 'nl', 'zh'],
  have: new Set<string>(),
  downloads: [] as string[],
  live: 0,
  maxLive: 0,
  failNext: false,
  hang: new Set<string>(), // a download that never settles
  dead: false, // the process was killed: nothing it still has queued reaches the phone
  translateCalls: [] as { texts: string[]; source: string; target: string }[],
  status: jest.fn(async () => 'downloadable'),
};
const reset = () => {
  fake.have = new Set(['en']);
  fake.downloads = [];
  fake.live = fake.maxLive = 0;
  fake.failNext = false;
  fake.dead = false;
  fake.hang = new Set();
  fake.translateCalls = [];
  fake.status.mockClear();
};
const mockNative = {
  mlkitLanguages: () => fake.languages,
  downloadedModels: async () => [...fake.have],
  async downloadModel(code: string) {
    if (fake.dead) throw new Error('killed');
    fake.downloads.push(code);
    if (fake.hang.has(code)) await new Promise(() => {});
    fake.maxLive = Math.max(fake.maxLive, ++fake.live);
    await new Promise((r) => setTimeout(r, 5));
    fake.live--;
    if (fake.failNext) throw new Error('offline');
    fake.have.add(code);
  },
  deleteModel: jest.fn(async (code: string) => void fake.have.delete(code)),
  async mlkitTranslate(texts: string[], source: string, target: string) {
    fake.translateCalls.push({ texts, source, target });
    if (!fake.have.has(source) || !fake.have.has(target)) throw new Error('model missing');
    return texts.map((t) => `${target}:${t}`);
  },
  status: (...a: unknown[]) => (fake.status as jest.Mock)(...a),
  detect: async () => null,
};
jest.mock('expo-modules-core', () => ({
  __esModule: true,
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (n: string) => (n === 'MeraLangPacks' ? mockNative : null),
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));

import { act } from '@testing-library/react-native';
import { advanceUntilDone, useFakeClock } from '@/test/helpers/clock';
import { setAppState } from '@/test/helpers';
import { MODEL_FAILED } from '@/lib/browser/browser-faults';
import { __resetBrowserFaultsForTests } from '@/lib/browser/report-fault';
import { createPageTranslator, type TranslatorNote } from '@/lib/browser/translator';
import logger from '@/lib/logger';
import { useNetworkStore } from '@/lib/stores/network-store';
import { getSetting } from '@/lib/database/services/setting-service';
import {
  BULK_SETTING_KEY,
  __resetLanguageModelsForTests,
  __setDownloadCeilingForTests,
  getModels,
  mlkitCodeOf,
  deleteModel,
  getAllModels,
  getModel,
  refreshModels,
  resumeBulkOnLaunch,
  useLanguageModels,
} from '@/lib/translation/language-models';
import { __resetPageTranslationForTests, __resetTranslationStateForTests, getArticleTranslationSupport, translateText } from '@/lib/translation-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';

const mockOnTranslateTask: jest.Mock = jest.requireMock('expo-translate-text').onTranslateTask;
const page = (declaredLanguage: string) => ({ url: 'https://pub.com/a', declaredLanguage, sample: 'x' });
const make = (appLanguage = 'nl') => {
  const notes: TranslatorNote[] = [];
  const tr = createPageTranslator({ target: appLanguage, appLanguage, enabled: true, articleUrl: 'https://pub.com/a', onNote: (n) => notes.push(n) });
  return { tr, notes };
};
const settle = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
};

beforeEach(() => {
  platform.OS = 'ios';
  reset();
  mockNative.deleteModel.mockClear();
  mockOnTranslateTask.mockReset();
  __resetLanguageModelsForTests();
  __resetTranslationStateForTests();
  __resetPageTranslationForTests();
  useAppLanguageStore.setState({ appLanguage: 'nl' });
});
// The reset cannot stop a download in flight: left running, it lands on the next test's phone.
afterEach(async () => {
  const state = () => useLanguageModels.getState();
  await settle(() => state().run.length === 0 && !state().bulk);
  expect(state()).toMatchObject({ run: [], bulk: false });
});

describe('a page in a language not on the phone', () => {
  it('downloads the missing model once, then translates with the real source', async () => {
    const { tr, notes } = make();
    expect(await tr.resolveSource(page('de'))).toBe('de');
    expect(fake.downloads).toEqual(['de', 'nl']);
    expect(notes[0]).toEqual({ kind: 'gettingModel', source: 'de', code: 'de' });
    expect(notes.slice(-2)).toEqual([{ kind: 'modelReady' }, { kind: 'engine', engine: 'device', page: expect.any(Number) }]); // the chip shows the phone
    expect(await tr.translate(['Hallo'], 'de', 'nl', ['other'])).toEqual(['nl:Hallo']);
    expect(fake.translateCalls).toEqual([{ texts: ['Hallo'], source: 'de', target: 'nl' }]);
    expect(mockOnTranslateTask).not.toHaveBeenCalled(); // no Apple sheet path
  });

  it('downloads a model once for two pages that need it', async () => {
    const a = make(), b = make();
    await Promise.all([a.tr.resolveSource(page('de')), b.tr.resolveSource(page('de'))]);
    expect(fake.downloads.filter((c) => c === 'de')).toHaveLength(1);
    expect(fake.maxLive).toBe(1);
  });

  it('says it failed, and leaves the page alone, when the download fails', async () => {
    fake.failNext = true;
    const { tr, notes } = make();
    expect(await tr.resolveSource(page('de'))).toBeNull();
    expect(notes[notes.length - 1]).toMatchObject({ kind: 'getFailed', source: 'de' });
    expect(await tr.translate(['Hallo'], 'de', 'nl', ['other'])).toEqual([null]);
    expect(useLanguageModels.getState().states.de).toBe('missing');
  });

  it('says nothing and downloads nothing when the models are on the phone', async () => {
    fake.have = new Set(['en', 'de', 'nl']);
    const { tr, notes } = make();
    expect(await tr.resolveSource(page('de'))).toBe('de');
    expect(notes).toEqual([{ kind: 'engine', engine: 'device', page: expect.any(Number) }]); // only where the page is translated
    expect(fake.downloads).toEqual([]);
  });
});

describe('Download all', () => {
  it('queues every missing model one at a time, persists the flag, and resumes after a relaunch', async () => {
    fake.failNext = false;
    getAllModels();
    await settle(() => fake.downloads.length >= 2);
    expect(await getSetting(BULK_SETTING_KEY)).toBe('1');
    // The app is closed mid-way: the in-memory queue is lost, the phone keeps what finished.
    const done = [...fake.have];
    expect(done.length).toBeLessThan(fake.languages.length);
    fake.dead = true;
    __resetLanguageModelsForTests();
    await new Promise((r) => setTimeout(r, 50));
    fake.dead = false;
    fake.downloads = [];
    fake.maxLive = 0;
    resumeBulkOnLaunch();
    await settle(() => fake.have.size === fake.languages.length);
    expect(fake.have.size).toBe(fake.languages.length);
    expect(fake.downloads.some((c) => done.includes(c))).toBe(false); // only what was missing
    expect(fake.maxLive).toBe(1);
    await settle(() => !useLanguageModels.getState().bulk);
    expect(await getSetting(BULK_SETTING_KEY)).toBe('0');
  });

  it('does nothing at launch when the flag is not set', async () => {
    resumeBulkOnLaunch();
    await new Promise((r) => setTimeout(r, 30));
    expect(fake.downloads).toEqual([]);
  });
});

describe('required models', () => {
  it('cannot be deleted while the app language needs them; others can', async () => {
    fake.have = new Set(['en', 'nl', 'fr']);
    await refreshModels();
    await deleteModel('nl');
    await deleteModel('en');
    expect(mockNative.deleteModel).not.toHaveBeenCalled();
    await deleteModel('fr');
    expect(mockNative.deleteModel).toHaveBeenCalledWith('fr');
    expect(useLanguageModels.getState().states.fr).toBe('missing');
  });
});

describe('Traditional Chinese on iOS', () => {
  it('stays on Apple: no ML Kit call, and a missing pack reaches the Get path', async () => {
    useAppLanguageStore.setState({ appLanguage: 'zh-Hant' });
    const { tr, notes } = make('zh-Hant');
    expect(await tr.resolveSource(page('de'))).toBeNull();
    expect(fake.status).toHaveBeenCalled();
    expect(notes).toEqual([{ kind: 'packMissing', source: 'de', target: 'zh-Hant' }]);
    expect(fake.downloads).toEqual([]);
    expect(fake.translateCalls).toEqual([]);
  });

  it('uses ML Kit for Simplified Chinese', async () => {
    useAppLanguageStore.setState({ appLanguage: 'zh-Hans' });
    const { tr } = make('zh-Hans');
    expect(await tr.resolveSource(page('de'))).toBe('de');
    expect(fake.downloads).toContain('zh');
  });
});

describe('the feed on iOS', () => {
  it('skips with no native call while the models are missing, then translates with source en', async () => {
    useAppLanguageStore.setState({ appLanguage: 'fr' });
    expect(await translateText('Hello', 'fr')).toBeNull();
    expect(fake.translateCalls).toEqual([]);
    expect(await getModels(['fr'])).toBe(true);
    const out = await translateText('Hello', 'fr');
    expect(out).toBe('fr:Hello');
    expect(fake.downloads).toEqual(['fr']);
    expect(fake.translateCalls).toEqual([{ texts: ['Hello'], source: 'en', target: 'fr' }]);
    expect(mockOnTranslateTask).not.toHaveBeenCalled();
  });

  it('keeps expo-translate-text for Traditional Chinese', async () => {
    mockOnTranslateTask.mockResolvedValue({ translatedTexts: '你好' });
    await translateText('Hello', 'zh-Hant');
    expect(fake.translateCalls).toEqual([]);
  });
});

describe('getModel', () => {
  it('answers true at once for a model already on the phone', async () => {
    fake.have = new Set(['en', 'de']);
    await refreshModels();
    expect(await getModel('de')).toBe(true);
    expect(fake.downloads).toEqual([]);
  });
});

describe('the download queue', () => {
  it('moves a model the reader is waiting on ahead of Download all', async () => {
    getAllModels();
    await settle(() => fake.downloads.length >= 1);
    void getModel('zh', { urgent: true });
    await settle(() => fake.downloads.length >= 2);
    expect(fake.downloads[1]).toBe('zh');
    expect(fake.maxLive).toBe(1);
  });

  it('moves one already queued by Download all to the front', async () => {
    getAllModels();
    await settle(() => fake.downloads.length >= 1);
    const asked = getModel('nl', { urgent: true });
    await settle(() => fake.downloads.length >= 2);
    expect(fake.downloads[1]).toBe('nl');
    expect(await asked).toBe(true);
    expect(fake.downloads.filter((c) => c === 'nl')).toHaveLength(1);
  });

  it('gives up on a download that never settles, marks it missing and releases the queue', async () => {
    __setDownloadCeilingForTests(20);
    fake.hang = new Set(['de']);
    const stuck = getModel('de');
    const next = getModel('fr');
    expect(await stuck).toBe(false);
    expect(useLanguageModels.getState().states.de).toBe('missing');
    expect(await next).toBe(true);
  });

  it('leaves no ceiling timer behind when a download fails', async () => {
    useFakeClock('2026-12-24T00:00:00Z');
    fake.failNext = true;
    expect(await advanceUntilDone(getModel('de'))).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('a download that failed, in Sentry', () => {
  const sent = () => (logger.captureMessage as jest.Mock).mock.calls;
  beforeEach(() => __resetBrowserFaultsForTests());
  afterEach(() => useNetworkStore.setState({ isConnected: true }));

  it('is reported once a launch, with no language in it', async () => {
    fake.failNext = true;
    await getModels(['de', 'fr']);
    await getModel('nl');
    expect(sent()).toEqual([[MODEL_FAILED, { level: 'error', extra: { stage: 'download', cause: 'failed', ms: expect.any(Number) } }]]);
  });

  it('says when it hit its limit', async () => {
    __setDownloadCeilingForTests(20);
    fake.hang = new Set(['de']);
    await getModel('de');
    expect(sent()).toEqual([[MODEL_FAILED, { level: 'error', extra: { stage: 'download', cause: 'limit', ms: expect.any(Number) } }]]);
  });

  it('is not reported offline, nor when the app was away meanwhile', async () => {
    fake.failNext = true;
    useNetworkStore.setState({ isConnected: false });
    await getModel('de');
    useNetworkStore.setState({ isConnected: true });
    const asked = getModel('fr');
    await act(async () => setAppState('background'));
    await act(async () => setAppState('active'));
    await asked;
    expect(sent()).toEqual([]);
  });
});

describe('the app codes of the 40 added languages reach ML Kit', () => {
  it('maps Norwegian, Filipino, Hebrew and both Chinese scripts to the model ML Kit has', () => {
    fake.languages = ['en', 'he', 'no', 'tl', 'zh', 'bn'];
    expect(mlkitCodeOf('no')).toBe('no');
    expect(mlkitCodeOf('nb-NO')).toBe('no');
    expect(mlkitCodeOf('tl')).toBe('tl');
    expect(mlkitCodeOf('fil-PH')).toBe('tl');
    expect(mlkitCodeOf('he')).toBe('he');
    expect(mlkitCodeOf('zh-Hans')).toBe('zh');
    expect(mlkitCodeOf('zh-Hant')).toBe('zh');
    expect(mlkitCodeOf('bn')).toBe('bn');
    fake.languages = ['ar', 'de', 'el', 'en', 'fr', 'nl', 'zh'];
  });
});

describe('the read pill on iOS', () => {
  it('follows the ML Kit languages, not Apple\'s per-language table', () => {
    expect(getArticleTranslationSupport('el', 'nl', 17).status).toBe('translatable'); // ML Kit has Greek, whatever the iOS version
    expect(getArticleTranslationSupport('tlh', 'nl').status).toBe('not-translatable');
  });

  it('keeps Apple\'s table for Traditional Chinese', () => {
    useAppLanguageStore.setState({ appLanguage: 'zh-Hant' });
    expect(getArticleTranslationSupport('el', 'zh-Hant', 14)).toMatchObject({ status: 'not-translatable' });
  });
});
