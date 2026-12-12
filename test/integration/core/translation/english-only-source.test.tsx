// Outside the browser the app shows text only in a language the reader knows (the app language or
// English) and translates only from English. The native ML Kit module is the only fake: language ID
// misreads short English, and any model request or translate call is recorded.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { createPageTranslator } from '@/lib/browser/translator';
import { translateTextDetailed, __resetTranslationStateForTests } from '@/lib/translation-service';
import { __resetLanguageModelsForTests, refreshModels } from '@/lib/translation/language-models';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('@/lib/lang-packs', () => ({
    __esModule: true,
    langPackStatus: jest.fn(),
    // ML Kit language ID on short English strings.
    detectLanguage: jest.fn(),
    mlkitLanguages: () => ['en', 'hi', 'it', 'da'],
    downloadedModels: async () => ['en', 'hi'],
    downloadModel: jest.fn().mockResolvedValue(undefined),
    mlkitTranslate: jest.fn(),
}));
const lp = jest.requireMock('@/lib/lang-packs') as { detectLanguage: jest.Mock; downloadModel: jest.Mock; mlkitTranslate: jest.Mock };
const translateCalls = () => lp.mlkitTranslate.mock.calls.map(([texts, source, target]) => ({ texts, source, target }));
const requestedModels = () => lp.downloadModel.mock.calls.map(([code]) => code);

const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;
beforeAll(initI18nEn);
beforeEach(async () => {
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(0, 100, 300, 20));
    __resetTranslationStateForTests();
    __resetLanguageModelsForTests();
    lp.detectLanguage.mockReset().mockResolvedValue('da');
    lp.downloadModel.mockReset().mockResolvedValue(undefined);
    lp.mlkitTranslate.mockReset().mockImplementation(async (texts: string[], _s: string, target: string) => texts.map((t) => `${target}:${t}`));
    useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map(), pending: new Set() });
    await refreshModels();
});

const settle = () => act(async () => {});

describe('English is the only source outside the browser', () => {
    it('an English string that detection calls Danish is translated from English, never asking for the da model', async () => {
        const result = await translateTextDetailed('Ajax Season', 'hi');
        expect(result).toEqual({ status: 'ok', text: 'hi:Ajax Season' });
        expect(lp.detectLanguage).not.toHaveBeenCalled();
        expect(requestedModels()).not.toContain('da');
        expect(translateCalls()).toEqual([{ texts: ['Ajax Season'], source: 'en', target: 'hi' }]);
    });

    it('a known non-English source is shown as written and asks for no model', async () => {
        expect((await translateTextDetailed('Roma vince', 'hi', { source: 'it' })).status).toBe('untranslatable');
        expect(requestedModels()).toEqual([]);
        expect(translateCalls()).toEqual([]);
    });
});

describe('which title a card shows', () => {
    const card = (p: Record<string, unknown>) => render(<ArticleCompactCardBase testID="c" {...p} />);

    it('a card whose only title is Italian is not shown to a Hindi reader, and no Italian model is asked for', async () => {
        await card({ titleOriginal: 'Roma vince il derby', sourceLanguage: 'it', languageCode: 'it' });
        await settle();
        expect(screen.queryByTestId('c')).toBeNull();
        expect(screen.queryByText('Roma vince il derby')).toBeNull();
        expect(requestedModels()).toEqual([]);
        expect(translateCalls()).toEqual([]);
    });

    it('an Italian original with an English title shows the English one, translated from English', async () => {
        await card({ titleEnglish: 'Roma win the derby', titleOriginal: 'Roma vince il derby', sourceLanguage: 'it', languageCode: 'it' });
        await waitFor(() => expect(screen.getByText('hi:Roma win the derby')).toBeTruthy());
        expect(translateCalls().map((c) => c.source)).toEqual(['en']);
    });

    it('a Hindi original for a Hindi reader shows as is, with no translation call', async () => {
        await card({ titleEnglish: 'Roma win the derby', titleOriginal: 'रोमा ने डर्बी जीता', sourceLanguage: 'hi', languageCode: 'hi' });
        await settle();
        expect(screen.getByText('रोमा ने डर्बी जीता')).toBeTruthy();
        expect(translateCalls()).toEqual([]);
    });
});

describe('the browser keeps its own path', () => {
    it('a page in Italian still asks for the Italian model', async () => {
        lp.detectLanguage.mockResolvedValue('it'); // the page's text, which wins over its declared lang
        const tr = createPageTranslator({ target: 'hi', appLanguage: 'hi', enabled: true, articleUrl: 'https://pub.com/a', onNote: () => {} });
        expect(await tr.resolveSource({ url: 'https://pub.com/a', declaredLanguage: 'it', sample: 'x' })).toBe('it');
        expect(requestedModels()).toContain('it');
    });
});
