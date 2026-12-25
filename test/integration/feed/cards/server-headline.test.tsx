// A card and the server's title for it. The native translator (ML Kit) is the only fake; the title
// store, the translation service and TranslatableDynamic are real.
import React from 'react';
import { AccessibilityInfo, Dimensions } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import { ArticleCardBase } from '@/components/custom/cards/ArticleCardBase';
import ArticleSuggestionCard from '@/components/custom/cards/ArticleSuggestionCard';
import ArticleSuggestionCompactCard from '@/components/custom/cards/ArticleSuggestionCompactCard';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { resetHeadlineTitles, setHeadlineTitles } from '@/lib/headline-titles/headline-title-store';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { __resetLanguageModelsForTests, refreshModels } from '@/lib/translation/language-models';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
let hold: Promise<void> | null = null;
jest.mock('@/lib/lang-packs', () => ({
    __esModule: true,
    langPackStatus: jest.fn(),
    detectLanguage: jest.fn(async () => null),
    mlkitLanguages: () => ['en', 'de', 'nl'],
    downloadedModels: async () => ['en', 'de', 'nl'],
    downloadModel: jest.fn(async () => undefined),
    mlkitTranslate: jest.fn(),
}));
const translate = jest.requireMock('@/lib/lang-packs').mlkitTranslate as jest.Mock;

const ID = 'a0000000000000000000000a';
const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;
const { width: W, height: H } = Dimensions.get('window');
/** Every measured view answers this box. */
let box: [number, number, number, number];
let reader: jest.SpyInstance;

beforeAll(initI18nEn);
beforeEach(async () => {
    hold = null;
    box = [0, 100, 300, 72];
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(...box));
    reader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    __resetTranslationStateForTests();
    __resetLanguageModelsForTests();
    resetHeadlineTitles();
    translate.mockReset().mockImplementation(async (texts: string[]) => {
        if (hold) await hold;
        return texts.map((t) => `phone:${t}`);
    });
    useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map(), pending: new Set() });
    await refreshModels();
});
afterEach(() => reader.mockRestore());

const props = { testID: 'card', titleEnglish: 'English headline', titleOriginal: 'Nederlandse kop', sourceLanguage: 'nl' };
const Card = (p: { id?: string }) => <ArticleCompactCardBase {...props} articleId={p.id} />;
const settle = () => act(async () => {});
const land = async (title: string) => {
    await act(async () => setHeadlineTitles('de', { [ID]: title }));
    await settle();
};
const fades = () => screen.root!.queryAll((n) => n.props.entering !== undefined, { includeSelf: true });
const boxStyle = () => screen.getByTestId('headline-box').props.style;

it('shows a stored title at once, without the phone translator and without a fade', async () => {
    await land('Server Titel');
    await render(<Card id={ID} />);
    expect(screen.getByText('Server Titel')).toBeTruthy();
    await settle();
    expect(translate).not.toHaveBeenCalled();
    expect(fades()).toHaveLength(0);
});

it('changes once, with a fade and the old height as minimum, when the title lands on screen', async () => {
    await render(<Card id={ID} />);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    const root = screen.getByTestId('card');

    await land('Server Titel');
    expect(screen.getByText('Server Titel')).toBeTruthy();
    expect(fades()).toHaveLength(1);
    expect(boxStyle()).toEqual(expect.objectContaining({ minHeight: 72 }));
    expect(screen.getByTestId('card')).toBe(root);
    expect(screen.getByTestId('card').props.accessibilityLabel).toContain('Server Titel');

    await land('Ein zweiter Titel');
    expect(screen.getByText('Server Titel')).toBeTruthy();
});

it('keeps its text when it was scrolled past, and starts with the server title when built anew', async () => {
    const first = await render(<Card id={ID} />);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    box = [0, -200, 300, 72];
    await land('Server Titel');
    box = [0, 100, 300, 72];
    await land('Ein zweiter Titel');
    expect(screen.getByText('phone:English headline')).toBeTruthy();
    await first.unmount();
    await render(<Card id={ID} />);
    expect(screen.getByText('Ein zweiter Titel')).toBeTruthy();
});

it.each([
    ['below the screen', [0, H + 10, 300, 72]],
    ['sideways off screen', [W, 100, 300, 72]],
    ['not measurable', [0, 0, 0, 0]],
] as const)('changes with no fade when %s', async (_name, at) => {
    await render(<Card id={ID} />);
    await settle();
    box = [...at];
    await land('Server Titel');
    expect(screen.getByText('Server Titel')).toBeTruthy();
    expect(fades()).toHaveLength(0);
    expect(boxStyle()?.minHeight).toBeUndefined();
});

it('changes nothing and announces nothing while a screen reader is on', async () => {
    reader.mockResolvedValue(true);
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await render(<Card id={ID} />);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    await land('Server Titel');
    expect(screen.getByText('phone:English headline')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
});

it('never shows a phone translation that finishes after the server title', async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    await render(<Card id={ID} />);
    await waitFor(() => expect(translate).toHaveBeenCalled());
    await land('Server Titel');
    await act(async () => release());
    await settle();
    expect(screen.getByText('Server Titel')).toBeTruthy();
    expect(screen.queryByText('phone:English headline')).toBeNull();
});

it('takes the full card the same way', async () => {
    await render(<ArticleCardBase {...props} articleId={ID} />);
    await settle();
    await land('Server Titel');
    expect(screen.getByText('Server Titel')).toBeTruthy();
    expect(boxStyle()).toEqual(expect.objectContaining({ minHeight: 72 }));
});

it('is as today with no articleId and with the switch off (no titles)', async () => {
    const title = () => {
        const { onLayout, ref, ...rest } = screen.getByText('phone:English headline').props;
        return rest;
    };
    const none = await render(<Card />);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    const today = title();
    await none.unmount();
    await render(<Card id={ID} />);
    await waitFor(() => expect(screen.getByText('phone:English headline')).toBeTruthy());
    expect(title()).toEqual(today);
    expect(boxStyle()?.minHeight).toBeUndefined();
    expect(fades()).toHaveLength(0);
});

const OTHER_ID = 'b0000000000000000000000b';

it('follows the article a recycled card is given and the app language', async () => {
    await act(async () => setHeadlineTitles('de', { [ID]: 'Titel eins', [OTHER_ID]: 'Titel zwei' }));
    const view = await render(<Card id={ID} />);
    expect(screen.getByText('Titel eins')).toBeTruthy();

    await view.rerender(<Card id={OTHER_ID} />);
    expect(screen.getByText('Titel zwei')).toBeTruthy();

    await act(async () => useAppLanguageStore.setState({ appLanguage: 'nl', cache: new Map() }));
    expect(screen.queryByText('Titel zwei')).toBeNull();
});

it('ignores a measurement that answers after the card moved to another article', async () => {
    const pending: ((...n: number[]) => void)[] = [];
    MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => pending.push(cb));
    const view = await render(<Card id={ID} />);
    await settle();
    await land('Titel eins');
    const stale = [...pending];
    pending.length = 0;

    await view.rerender(<Card id={OTHER_ID} />);
    await settle();
    await act(async () => setHeadlineTitles('de', { [OTHER_ID]: 'Titel zwei' }));
    await settle();
    await act(async () => pending.forEach((cb) => cb(0, 100, 300, 50)));
    expect(boxStyle()).toEqual(expect.objectContaining({ minHeight: 50 }));

    await act(async () => stale.forEach((cb) => cb(0, 100, 300, 72)));
    expect(screen.getByText('Titel zwei')).toBeTruthy();
    expect(boxStyle()).toEqual(expect.objectContaining({ minHeight: 50 }));
});

it.each([
    ['card', ArticleSuggestionCard],
    ['compact card', ArticleSuggestionCompactCard],
])('asks for the title by the article id, not the row id, on the suggestion %s', async (_name, Suggestion) => {
    await act(async () => setHeadlineTitles('de', { [ID]: 'Server Titel' }));
    const suggestion = {
        _id: 'saved-row-1',
        articleId: ID,
        clusters: [],
        relevance: 0.5,
        reason: '',
        title_en: 'English headline',
        title_original: 'Nederlandse kop',
        language_code: 'nl',
        createdAt: '2026-12-25T00:00:00.000Z',
        firstPubDate: '2026-12-25T00:00:00.000Z',
        userTopicIds: [],
    } as unknown as ForYouSuggestion;
    await render(<Suggestion suggestion={suggestion} onPress={() => {}} />);
    expect(await screen.findByText('Server Titel')).toBeTruthy();
});
