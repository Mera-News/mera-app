// The language a text is written in decides what the translator is asked. The native ML Kit module
// is the only fake: it echoes its input when it is told the wrong source (as the real one does) and
// records every (source, target) it was asked. The service, the models store, the app language
// store and TranslatableDynamic are real.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { createPageActiveSource, PageActiveContext } from '@/components/custom/nav/page-active';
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
    'Storm tonight': 'en',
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
    it('a Hindi text with textLanguage hi is shown as written: nothing is translated from Hindi', async () => {
        await render(<TranslatableDynamic text="हिंदी शीर्षक" textLanguage="hi" />);
        await settle();
        expect(screen.getByText('हिंदी शीर्षक')).toBeTruthy();
        expect(calls()).toEqual([]);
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

    it('with no language at all the text is taken as English: no detection, no model for another language', async () => {
        lp.detectLanguage.mockResolvedValue('hi');
        const first = await translateTextDetailed('Dutch cabinet falls', 'pt');
        expect(first).toEqual({ status: 'ok', text: 'pt:Dutch cabinet falls' });
        expect(lp.detectLanguage).not.toHaveBeenCalled();
        expect(calls().map((c) => c.source)).toEqual(['en']);
    });

    it('a text whose source is not English is shown as written, with no call', async () => {
        const out = await Promise.all([
            translateTextDetailed('हिंदी शीर्षक', 'pt', { source: 'hi' }),
            translateTextDetailed('Dutch cabinet falls', 'pt', { source: 'en' }),
        ]);
        expect(out.map((r) => r.status)).toEqual(['untranslatable', 'ok']);
        expect(calls().map((c) => c.source)).toEqual(['en']);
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
        await render(<TranslatableDynamic text="Dutch cabinet falls" textLanguage="en" />);
        await waitFor(() => expect(screen.getByText('pt:Dutch cabinet falls')).toBeTruthy());
        await act(async () => useAppLanguageStore.setState({ cache: new Map() }));
        await waitFor(() => expect(calls()).toHaveLength(2));
        await waitFor(() => expect(screen.getByText('pt:Dutch cabinet falls')).toBeTruthy());
    });
});

// Two nodes can hold one text: Profile's fact card (no language) under the topics sheet's title (English).
describe('the same text in two places', () => {
    const later = () => {
        let release!: () => void;
        hold = new Promise((r) => (release = r));
        return () => { hold = null; release(); };
    };

    it('one that names the language and one that does not are both translated', async () => {
        const release = later();
        const card = <TranslatableDynamic key="card" text="Dutch cabinet falls" />;
        const view = await render(<>{card}</>);
        await waitFor(() => expect(calls()).toHaveLength(1));
        await view.rerender(<>{card}<TranslatableDynamic key="title" text="Dutch cabinet falls" textLanguage="en" /></>);
        await act(() => new Promise((r) => setTimeout(r, 50)));
        release();
        await waitFor(() => expect(screen.getAllByText('pt:Dutch cabinet falls')).toHaveLength(2), { timeout: 1500 });
        expect(screen.queryByText('Dutch cabinet falls')).toBeNull();
    });

    it('one asks itself when the request it waited on was dropped and its node is no longer looked at', async () => {
        const release = later();
        const hidden = createPageActiveSource(false);
        const under = (
            <PageActiveContext.Provider key="under" value={hidden}>
                <TranslatableDynamic text="Dutch cabinet falls" textLanguage="en" />
            </PageActiveContext.Provider>
        );
        // The first text holds the one slot, so the second is still queued when the route changes.
        const first = <TranslatableDynamic key="first" text="Storm tonight" textLanguage="en" />;
        const view = await render(<>{first}</>);
        await waitFor(() => expect(calls()).toHaveLength(1));
        await view.rerender(<>{first}{under}</>);
        await waitFor(() => expect(useAppLanguageStore.getState().pending.has('Dutch cabinet falls')).toBe(true));
        await view.rerender(<>{first}{under}<TranslatableDynamic key="title" text="Dutch cabinet falls" textLanguage="en" /></>);
        await act(() => new Promise((r) => setTimeout(r, 50)));
        await act(async () => bumpTranslationEpoch('route'));
        release();
        await waitFor(() => expect(screen.getAllByText('pt:Dutch cabinet falls')).toHaveLength(2), { timeout: 1500 });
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
