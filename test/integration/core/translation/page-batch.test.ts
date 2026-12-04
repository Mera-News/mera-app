// Page batches go through the same one-slot queue as feed translation, with the page's real source
// language, only when the pack is installed. Fakes sit at the module edge: expo-translate-text
// (integration setup) and lib/lang-packs.
import { Platform } from 'react-native';

const platform = Platform as { OS: string };
const mockOnTranslateTask: jest.Mock = jest.requireMock('expo-translate-text').onTranslateTask;

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: {
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
  },
}));

// A device that can translate, so a feed call reaches the native module.
jest.mock('expo-device', () => ({
  __esModule: true,
  ...jest.requireActual('expo-device'),
  isDevice: true,
}));

jest.mock('@/lib/lang-packs', () => ({
  __esModule: true,
  langPackStatus: jest.fn(),
  detectLanguage: jest.fn(),
  mlkitLanguages: () => [],
  downloadedModels: async () => [],
}));
const mockStatus = jest.requireMock('@/lib/lang-packs').langPackStatus as jest.Mock;

import {
  __resetPageTranslationForTests,
  __resetTranslationStateForTests,
  bumpPageEpoch,
  isTranslationVerified,
  preparePageLanguage,
  setLateTranslationSink,
  translatePageBatch,
  translateText,
} from '@/lib/translation-service';

const keyed = (texts: Record<string, string>) => ({ translatedTexts: texts });

beforeEach(() => {
  mockOnTranslateTask.mockReset();
  mockStatus.mockReset();
  mockStatus.mockResolvedValue('installed');
  __resetTranslationStateForTests();
  __resetPageTranslationForTests();
});

describe('translatePageBatch', () => {
  // Android has no verify gate, so a feed call reaches the native module at once.
  const onAndroid = () => {
    beforeEach(() => {
      platform.OS = 'android';
    });
    afterEach(() => {
      platform.OS = 'ios';
    });
  };

  it('sends the real source language and an index-keyed object, one call per batch', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'Hallo', '1': 'Welt' }));

    const out = await translatePageBatch(['Hello', 'World'], 'fr', 'de', { epoch: 0 });

    expect(out).toEqual(['Hallo', 'Welt']);
    expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
    expect(mockOnTranslateTask).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { '0': 'Hello', '1': 'World' },
        sourceLangCode: 'fr',
        targetLangCode: 'de',
      }),
    );
  });

  it('keeps the original (null) for a key the answer lacks', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '1': 'Welt' }));

    expect(await translatePageBatch(['Hello', 'World'], 'fr', 'de', { epoch: 0 })).toEqual([
      null,
      'Welt',
    ]);
  });

  describe('with a feed call in flight', () => {
    onAndroid();

    it('never overlaps a feed translation in flight', async () => {
      let finishFeed!: (v: unknown) => void;
      mockOnTranslateTask.mockImplementationOnce(() => new Promise((r) => (finishFeed = r)));
      mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'Hallo' }));

      const feed = translateText('Feed headline', 'de');
      // The feed call detects its source in the slot before it reaches the native module.
      for (let i = 0; i < 10; i++) await Promise.resolve();
      const page = translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 });
      await new Promise((r) => setTimeout(r, 20));
      expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);

      finishFeed({ translatedTexts: 'Titre' });
      await feed;
      expect(await page).toEqual(['Hallo']);
      expect(mockOnTranslateTask).toHaveBeenCalledTimes(2);
    });

    it('drops a batch from an older epoch without a native call', async () => {
      bumpPageEpoch();
      const latest = bumpPageEpoch();

      expect(await translatePageBatch(['Hello'], 'fr', 'de', { epoch: latest - 1 })).toEqual([
        null,
      ]);
      expect(mockOnTranslateTask).not.toHaveBeenCalled();
    });

    it('drops a queued batch when a newer epoch arrives before it dispatches', async () => {
      let finishFeed!: (v: unknown) => void;
      mockOnTranslateTask.mockImplementationOnce(() => new Promise((r) => (finishFeed = r)));

      const feed = translateText('Feed headline', 'de');
      // The feed call detects its source in the slot before it reaches the native module.
      for (let i = 0; i < 10; i++) await Promise.resolve();
      const page = translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 });
      bumpPageEpoch();
      finishFeed({ translatedTexts: 'Titre' });
      await feed;

      expect(await page).toEqual([null]);
      expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
    });
  });

  it.each(['downloadable', 'unsupported'])(
    'resolves nulls with no native call when the pack is %s',
    async (status) => {
      mockStatus.mockResolvedValue(status);

      expect(await translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 })).toEqual([null]);
      expect(mockOnTranslateTask).not.toHaveBeenCalled();
    },
  );

  it('checks the pack once per pair per epoch', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'x' }));

    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });
    await translatePageBatch(['b'], 'fr', 'de', { epoch: 0 });
    expect(mockStatus).toHaveBeenCalledTimes(1);

    const next = bumpPageEpoch();
    await translatePageBatch(['c'], 'fr', 'de', { epoch: next });
    expect(mockStatus).toHaveBeenCalledTimes(2);
  });

  it('trips the pair breaker after three failures in a row', async () => {
    mockOnTranslateTask.mockRejectedValue(new Error('boom'));

    for (let i = 0; i < 3; i++) {
      expect(await translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 })).toEqual([null]);
    }
    expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);

    expect(await translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 })).toEqual([null]);
    expect(mockOnTranslateTask).toHaveBeenCalledTimes(3);

    // Another pair is unaffected.
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'Hola' }));
    expect(await translatePageBatch(['Hello'], 'fr', 'es', { epoch: 0 })).toEqual(['Hola']);
  });

  it('keeps only 40 items per batch and answers the rest with null', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'x' }));
    const texts = Array.from({ length: 41 }, (_, i) => `t${i}`);

    const out = await translatePageBatch(texts, 'fr', 'de', { epoch: 0 });

    const input = mockOnTranslateTask.mock.calls[0][0].input;
    expect(Object.keys(input)).toHaveLength(40);
    expect(out).toHaveLength(41);
    expect(out[40]).toBeNull();
  });

  it('a late page answer neither verifies the language nor reaches the late sink', async () => {
    jest.useFakeTimers();
    try {
      const sink = jest.fn();
      setLateTranslationSink(sink);
      let land!: (v: unknown) => void;
      mockOnTranslateTask.mockImplementationOnce(() => new Promise((r) => (land = r)));

      const page = translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 });
      await jest.advanceTimersByTimeAsync(20_001);
      expect(await page).toEqual([null]);

      land(keyed({ '0': 'Hallo' }));
      await jest.advanceTimersByTimeAsync(0);
      expect(sink).not.toHaveBeenCalled();
      expect(isTranslationVerified('de')).toBe(false);
    } finally {
      setLateTranslationSink(null);
      jest.useRealTimers();
    }
  });

  it('a success resets the failure count', async () => {
    mockOnTranslateTask
      .mockRejectedValueOnce(new Error('boom'))
      .mockRejectedValueOnce(new Error('boom'));
    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });
    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });
    mockOnTranslateTask.mockResolvedValueOnce(keyed({ '0': 'ok' }));
    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });
    mockOnTranslateTask
      .mockRejectedValueOnce(new Error('boom'))
      .mockRejectedValueOnce(new Error('boom'));
    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });
    await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 });

    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'still open' }));
    expect(await translatePageBatch(['a'], 'fr', 'de', { epoch: 0 })).toEqual(['still open']);
  });
});

describe('translatePageBatch on Android', () => {
  beforeEach(() => {
    platform.OS = 'android';
  });
  afterEach(() => {
    platform.OS = 'ios';
  });

  it('maps both the source and the target to ML Kit codes', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': '你好' }));

    await translatePageBatch(['Hello'], 'zh-Hant', 'zh-Hans', { epoch: 0 });

    expect(mockOnTranslateTask).toHaveBeenCalledWith(
      expect.objectContaining({ sourceLangCode: 'zh', targetLangCode: 'zh' }),
    );
    // The pack check gets the ML Kit codes too, or zh is always unsupported.
    expect(mockStatus).toHaveBeenCalledWith('zh', 'zh');
  });

  it('keeps the real source, never auto', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'Hallo' }));

    await translatePageBatch(['Hello'], 'fr', 'de', { epoch: 0 });

    expect(mockOnTranslateTask).toHaveBeenCalledWith(
      expect.objectContaining({ sourceLangCode: 'fr' }),
    );
  });
});

describe('preparePageLanguage on Android', () => {
  beforeEach(() => {
    platform.OS = 'android';
  });
  afterEach(() => {
    platform.OS = 'ios';
  });

  it('fetches the pair through one translate call with ML Kit codes', async () => {
    mockOnTranslateTask.mockResolvedValue(keyed({ '0': 'x' }));
    expect(await preparePageLanguage('zh-Hant', 'hi')).toBe(true);
    expect(mockOnTranslateTask).toHaveBeenCalledTimes(1);
    expect(mockOnTranslateTask).toHaveBeenCalledWith(expect.objectContaining({ sourceLangCode: 'zh', targetLangCode: 'hi' }));
  });

  it('answers false when the download fails', async () => {
    mockOnTranslateTask.mockRejectedValue(new Error('no network'));
    expect(await preparePageLanguage('fr', 'hi')).toBe(false);
  });
});
