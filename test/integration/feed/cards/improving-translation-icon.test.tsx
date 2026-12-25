// The glyph beside a card's headline while a better translation is on its way.
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import { ArticleCardBase } from '@/components/custom/cards/ArticleCardBase';
import ImprovingTranslationIcon from '@/components/custom/ImprovingTranslationIcon';
import { expectHeadlineTitles, resetHeadlineTitles, setHeadlineTitles } from '@/lib/headline-titles/headline-title-store';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { __resetLanguageModelsForTests, refreshModels } from '@/lib/translation/language-models';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('@/lib/lang-packs', () => ({
    __esModule: true,
    langPackStatus: jest.fn(),
    detectLanguage: jest.fn(async () => null),
    mlkitLanguages: () => ['en', 'de', 'nl'],
    downloadedModels: async () => ['en', 'de', 'nl'],
    downloadModel: jest.fn(async () => undefined),
    mlkitTranslate: jest.fn(async (texts: string[]) => texts.map((t) => `phone:${t}`)),
}));

const ID = 'a0000000000000000000000a';
const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;
const LABEL = 'Improving translation';
const props = { testID: 'card', titleEnglish: 'English headline', titleOriginal: 'Nederlandse kop', sourceLanguage: 'nl', articleId: ID };
const settle = () => act(async () => {});
const run = (fn: () => void) => act(async () => fn());
const glyph = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true });
const label = () => screen.getByTestId('card').props.accessibilityLabel as string;
let loop: jest.SpyInstance;

beforeAll(initI18nEn);
beforeEach(async () => {
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(0, 100, 300, 72));
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    loop = jest.spyOn(require('react-native').Animated, 'loop');
    __resetTranslationStateForTests();
    __resetLanguageModelsForTests();
    resetHeadlineTitles();
    useDisplayPrefsStore.setState({ liteMode: false });
    useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map(), pending: new Set() });
    await refreshModels();
});
afterEach(() => jest.restoreAllMocks());

const shown = async (el: React.ReactElement) => {
    await render(el);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    await settle();
};

it('draws nothing while no server title is expected', async () => {
    await shown(<ArticleCompactCardBase {...props} />);
    expect(glyph('improving-translation')).toBeNull();
    expect(glyph('improving-translation-done')).toBeNull();
});

it.each([ArticleCompactCardBase, ArticleCardBase])('loops while the title is expected, then ends as the plain glyph', async (Card) => {
    await run(() => expectHeadlineTitles([ID], true));
    await shown(<Card {...props} />);
    expect(glyph('improving-translation')).toBeTruthy();
    expect(loop).toHaveBeenCalled();
    expect(label()).toContain(`phone:English headline, ${LABEL}`);

    await run(() => setHeadlineTitles('de', { [ID]: 'Server Titel' }));
    await run(() => expectHeadlineTitles([ID], false));
    await settle();
    expect(screen.getByText('Server Titel')).toBeTruthy();
    expect(glyph('improving-translation')).toBeNull();
    expect(glyph('improving-translation-done')).toBeTruthy();
    expect(label()).not.toContain(LABEL);
});

it('quietly becomes the plain glyph when the title never comes', async () => {
    await run(() => expectHeadlineTitles([ID], true));
    await shown(<ArticleCompactCardBase {...props} />);
    await run(() => expectHeadlineTitles([ID], false));
    expect(screen.getByText('phone:English headline')).toBeTruthy();
    expect(glyph('improving-translation-done')).toBeTruthy();
    expect(label()).not.toContain(LABEL);
});

it('stands still in Lite, still marked as working', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    await render(<ImprovingTranslationIcon working />);
    expect(glyph('improving-translation')).toBeTruthy();
    expect(loop).not.toHaveBeenCalled();
});
