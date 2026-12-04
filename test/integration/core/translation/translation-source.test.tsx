// The language a text is written in decides what the translator is asked. The native ML Kit module
// is the only fake: it echoes its input when it is told the wrong source (as the real one does) and
// records every (source, target) it was asked. The service, the models store, the app language
// store and TranslatableDynamic are real.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { translateTextDetailed, __resetTranslationStateForTests } from '@/lib/translation-service';
import { __resetLanguageModelsForTests, refreshModels } from '@/lib/translation/language-models';
import { translationCacheKey, useAppLanguageStore } from '@/lib/stores/app-language-store';
import { bumpTranslationEpoch } from '@/lib/translation-queue';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));

// What each text really is. The fake translates only from the right source.
const TRUTH: Record<string, string> = {
    'हिंदी शीर्षक': 'hi',
    'Dutch cabinet falls': 'en',
    'ଓଡ଼ିଆ ଶୀର୍ଷକ': 'or',
    '日本語の見出し': 'ja',
};
let hold: Promise<void> | null = null;
jest.mock('@/lib/lang-packs', () => ({
    __esModule: true,
    langPackStatus: jest.fn(),
    detectLanguage: jest.fn(),
    // ML Kit has no Odia model.
    mlkitLanguages: () => ['en', 'pt', 'hi', 'fr', 'ja'],
    downloadedModels: async () => ['en', 'pt', 'hi', 'fr'],
    downloadModel: jest.fn().mockResolvedValue(undefined),
    mlkitTranslate: jest.fn(),
}));
const lp = jest.requireMock('@/lib/lang-packs') as {
    detectLanguage: jest.Mock;
    downloadModel: jest.Mock;
    mlkitTranslate: jest.Mock;
};
const calls = () => lp.mlkitTranslate.mock.calls.map(([texts, source, target]) => ({ texts, source, target }));

beforeAll(initI18nEn);
beforeEach(async () => {
    hold = null;
    __resetTranslationStateForTests();
    __resetLanguageModelsForTests();
    lp.detectLanguage.mockReset().mockResolvedValue(null);
    lp.downloadModel.mockReset().mockResolvedValue(undefined);
    lp.mlkitTranslate.mockReset().mockImplementation(async (texts: string[], source: string, target: string) => {
        if (hold) await hold;
        return texts.map((t) => (TRUTH[t] === source ? `${target}:${t}` : t));
    });
    useAppLanguageStore.setState({ appLanguage: 'pt', cache: new Map(), pending: new Set() });
    await refreshModels();
});

const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;
beforeEach(() => {
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(0, 100, 300, 20));
});
const settle = () => act(async () => {});
const cached = (text: string, source: string | null) => useAppLanguageStore.getState().cache.get(translationCacheKey(text, source));

describe('the source reaches the translator', () => {
    it('a Hindi text with textLanguage hi asks (hi, pt) and shows the Portuguese', async () => {
        await render(<TranslatableDynamic text="हिंदी शीर्षक" textLanguage="hi" />);
        await waitFor(() => expect(screen.getByText('pt:हिंदी शीर्षक')).toBeTruthy());
        expect(calls()).toEqual([{ texts: ['हिंदी शीर्षक'], source: 'hi', target: 'pt' }]);
    });

    it('an English text beside an original asks from en', async () => {
        await render(<TranslatableDynamic text="Dutch cabinet falls" originalText="ଓଡ଼ିଆ ଶୀର୍ଷକ" originalLanguage="or" />);
        await waitFor(() => expect(screen.getByText('pt:Dutch cabinet falls')).toBeTruthy());
        expect(calls().map((c) => c.source)).toEqual(['en']);
    });

    it('text that fell back to an Odia original, with no Odia model, shows as written: no call, no glyph', async () => {
        await render(<TranslatableDynamic text="ଓଡ଼ିଆ ଶୀର୍ଷକ" originalText="ଓଡ଼ିଆ ଶୀର୍ଷକ" originalLanguage="or" />);
        await settle();
        await waitFor(() => expect(useAppLanguageStore.getState().pending.size).toBe(0));
        expect(calls()).toEqual([]);
        expect(screen.getByText('ଓଡ଼ିଆ ଶୀର୍ଷକ')).toBeTruthy();
        expect(screen.queryByTestId('translatable-failed', { includeHiddenElements: true })).toBeNull();
    });

    it('a source that is already the app language is shown as is, with no request', async () => {
        await render(<TranslatableDynamic text="Olá" textLanguage="pt-BR" />);
        await settle();
        expect(calls()).toEqual([]);
        expect(screen.getByText('Olá')).toBeTruthy();
    });

    it('with no language at all the service detects it once per text, in the slot, and remembers', async () => {
        lp.detectLanguage.mockResolvedValue('hi');
        const first = await translateTextDetailed('हिंदी शीर्षक', 'pt');
        const second = await translateTextDetailed('हिंदी शीर्षक', 'pt');
        expect(first).toEqual({ status: 'ok', text: 'pt:हिंदी शीर्षक' });
        expect(second.status).toBe('ok');
        expect(lp.detectLanguage).toHaveBeenCalledTimes(1);
        expect(calls().map((c) => c.source)).toEqual(['hi', 'hi']);
    });

    it('texts of two languages asked together go as one call per source', async () => {
        lp.detectLanguage.mockImplementation(async (t: string) => TRUTH[t] ?? null);
        const out = await Promise.all([
            translateTextDetailed('हिंदी शीर्षक', 'pt'),
            translateTextDetailed('Dutch cabinet falls', 'pt'),
        ]);
        expect(out.map((r) => r.text)).toEqual(['pt:हिंदी शीर्षक', 'pt:Dutch cabinet falls']);
        expect(calls().map((c) => c.source).sort()).toEqual(['en', 'hi']);
    });

    it('a source equal to the target is returned as ok with no native call', async () => {
        expect(await translateTextDetailed('Olá', 'pt', { source: 'pt' })).toEqual({ status: 'ok', text: 'Olá' });
        expect(calls()).toEqual([]);
    });
});

describe('an echo is not a translation', () => {
    it('is never cached, and the next request goes out again', async () => {
        const wrong = { source: 'en' };
        expect((await translateTextDetailed('हिंदी शीर्षक', 'pt', wrong)).status).toBe('untranslatable');
        expect((await translateTextDetailed('हिंदी शीर्षक', 'pt', wrong)).status).toBe('untranslatable');
        expect(calls()).toHaveLength(2);
        expect(cached('हिंदी शीर्षक', 'en')).toBeUndefined();
    });

    it('with an assumed source it asks once more with the language the text detects as', async () => {
        // Nothing detects it at first (the assumed English echoes), then the detector finds Hindi.
        lp.detectLanguage.mockResolvedValueOnce(null).mockResolvedValue('hi');
        const result = await translateTextDetailed('हिंदी शीर्षक', 'pt');
        expect(result).toEqual({ status: 'ok', text: 'pt:हिंदी शीर्षक' });
        expect(calls().map((c) => c.source)).toEqual(['en', 'hi']);
    });
});

describe('the language of the cache', () => {
    it('a call in flight for a language the reader left never lands in the new one', async () => {
        let release!: () => void;
        hold = new Promise((r) => (release = r));
        await render(<TranslatableDynamic text="Dutch cabinet falls" textLanguage="en" />);
        await waitFor(() => expect(calls()).toHaveLength(1));
        // Back to Hindi while the Portuguese call is out; its answer must not be kept.
        lp.mlkitTranslate.mockImplementation(() => new Promise(() => {}));
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map(), pending: new Set() }));
        release();
        await settle();
        await settle();
        expect([...useAppLanguageStore.getState().cache.values()]).toEqual([]);
        expect(screen.getByText('Dutch cabinet falls')).toBeTruthy();
    });

    it('a translation evicted from the cache is asked for again', async () => {
        await render(<TranslatableDynamic text="हिंदी शीर्षक" textLanguage="hi" />);
        await waitFor(() => expect(screen.getByText('pt:हिंदी शीर्षक')).toBeTruthy());
        await act(async () => useAppLanguageStore.setState({ cache: new Map() }));
        await waitFor(() => expect(calls()).toHaveLength(2));
        await waitFor(() => expect(screen.getByText('pt:हिंदी शीर्षक')).toBeTruthy());
    });
});

describe('a language switch round trip', () => {
    it('pt (queued) -> hi -> pt asks again and shows the Portuguese', async () => {
        let release!: () => void;
        hold = new Promise((r) => (release = r));
        await render(
            <>
                <TranslatableDynamic text="हिंदी शीर्षक" textLanguage="hi" />
                <TranslatableDynamic text="Dutch cabinet falls" textLanguage="en" />
            </>,
        );
        // The first holds the one slot; the second waits behind it.
        await waitFor(() => expect(calls()).toHaveLength(1));
        await act(async () => {
            useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map(), pending: new Set() });
            bumpTranslationEpoch('language');
        });
        await settle();
        await act(async () => useAppLanguageStore.setState({ appLanguage: 'pt', cache: new Map(), pending: new Set() }));
        hold = null;
        release();
        await waitFor(() => expect(screen.getByText('pt:Dutch cabinet falls')).toBeTruthy());
    });

    it('a Hindi title is translated into an English app (hi -> en)', async () => {
        useAppLanguageStore.setState({ appLanguage: 'en', cache: new Map(), pending: new Set() });
        await render(<TranslatableDynamic text="हिंदी शीर्षक" textLanguage="hi" />);
        await waitFor(() => expect(screen.getByText('en:हिंदी शीर्षक')).toBeTruthy());
        expect(calls()).toEqual([{ texts: ['हिंदी शीर्षक'], source: 'hi', target: 'en' }]);
    });

    it('a detected source whose model lands later is asked again', async () => {
        lp.detectLanguage.mockResolvedValue('ja');
        await render(<TranslatableDynamic text="日本語の見出し" />);
        await waitFor(() => expect(screen.getByText('pt:日本語の見出し')).toBeTruthy());
        expect(calls().map((c) => c.source)).toEqual(['ja']);
    });
});

describe('the ledger', () => {
    it('an untranslatable answer clears an earlier failure', async () => {
        const { useTextTranslationFailed } = require('@/lib/translation-service');
        const { renderHook } = require('@testing-library/react-native');
        lp.mlkitTranslate.mockRejectedValueOnce(new Error('boom'));
        expect((await translateTextDetailed('Dutch cabinet falls', 'pt', { source: 'en' })).status).toBe('failed');
        const hook = await renderHook(() => useTextTranslationFailed('Dutch cabinet falls', 'pt', 'en'));
        expect(hook.result.current).toBe(true);
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60 * 1000);
        lp.mlkitTranslate.mockImplementation(async (texts: string[]) => texts);
        expect((await translateTextDetailed('Dutch cabinet falls', 'pt', { source: 'en' })).status).toBe('untranslatable');
        await settle();
        expect(hook.result.current).toBe(false);
        jest.restoreAllMocks();
    });
});
