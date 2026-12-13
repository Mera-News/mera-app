// The read block: Read on <publication>, opened by the screen's handler, and Read on Google Translate
// above it only for a language this phone cannot translate while pages translate on the phone.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import ReadTranslateActions from '@/components/custom/news-detail/ReadTranslateActions';
import { buildGoogleTranslateUrl } from '@/lib/translation-service';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/stores/app-language-store', () => ({
    useAppLanguage: () => 'en',
    useAppLanguageStore: { getState: () => ({ appLanguage: 'en' }) },
}));
let mockBrowserMode: 'hybrid' | 'device' = 'device';
let mockProcessingMode = 'CLOUD';
jest.mock('@/lib/stores/browser-settings-store', () => ({
    useBrowserSettingsStore: (pick: (s: { translationMode: string }) => unknown) => pick({ translationMode: mockBrowserMode }),
}));
jest.mock('@/lib/stores/mera-protocol-store', () => ({
    useMeraProtocolStore: (pick: (s: { processingMode: string }) => unknown) => pick({ processingMode: mockProcessingMode }),
}));
jest.mock('@/lib/stores/publication-display-store', () => ({ useDisplayPublication: (name: string) => name }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));
import * as WebBrowser from 'expo-web-browser';
const mockAttest = jest.fn(async (..._a: unknown[]) => ({}));
jest.mock('@/lib/llm/provider-e2ee', () => ({ attestProfile: (...a: unknown[]) => mockAttest(...a) }));
jest.mock('@/lib/llm/cloudComplete', () => ({ usesGateway: () => true }));

const onOpenUrl = jest.fn();
const mount = async (sourceLanguage: string | null) =>
    await render(
        <ReadTranslateActions
            articleUrl="https://example.com/story"
            sourceLanguage={sourceLanguage}
            publicationName="Example News"
            onOpenUrl={onOpenUrl}
        />,
    );

beforeAll(initI18nEn);

describe('ReadTranslateActions', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockBrowserMode = 'device';
        mockProcessingMode = 'CLOUD';
    });

    it.each([null, 'de', 'en'])('shows only the publisher pill for language %p', async (lang) => {
        await mount(lang);
        expect(screen.getByTestId('detail-read-publisher').props.accessibilityLabel).toBe('Read on Example News');
        expect(screen.queryByTestId('detail-read-google-translate')).toBeNull();
        expect(screen.queryByTestId('detail-how-to-translate')).toBeNull();
        expect(screen.queryByTestId('detail-about-translation')).toBeNull();
    });

    // Punjabi and Malayalam: no ML Kit model and not in Apple's table.
    it.each(['pa', 'ml'])('puts Read on Google Translate above the publisher pill for %p', async (lang) => {
        await mount(lang);
        expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([
            'Read on Google Translate, opens outside Mera',
            'Read on Example News',
        ]);
    });

    // Hybrid translation covers every language, so Google Translate stays in the ••• menu only (owner).
    it.each(['pa', 'ml'])('shows only the green publisher pill for %p when pages translate in hybrid mode', async (lang) => {
        mockBrowserMode = 'hybrid';
        await mount(lang);
        expect(screen.queryByTestId('detail-read-google-translate')).toBeNull();
        expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Read on Example News']);
    });

    it('keeps the Google Translate pill when On this phone processing overrides hybrid', async () => {
        mockBrowserMode = 'hybrid';
        mockProcessingMode = 'ON_DEVICE';
        await mount('pa');
        expect(screen.getByTestId('detail-read-google-translate')).toBeTruthy();
    });

    it('opens Google Translate on the referred article in the app language, outside the in-app browser', async () => {
        await mount('pa');
        fireEvent.press(screen.getByTestId('detail-read-google-translate'));
        const url = new URL((WebBrowser.openBrowserAsync as jest.Mock).mock.calls[0][0]);
        expect(url.origin + url.pathname).toBe('https://translate.google.com/translate');
        expect(url.searchParams.get('tl')).toBe('en');
        expect(url.searchParams.get('u')).toMatch(/^https:\/\/example\.com\/story\?.*utm_source=/);
        expect(onOpenUrl).not.toHaveBeenCalled();
    });

    it.each([['zh-Hans', 'zh-CN'], ['zh-Hant', 'zh-TW'], ['pt-BR', 'pt-BR']])('asks Google for %p as %p', (app, tl) => {
        expect(new URL(buildGoogleTranslateUrl('https://example.com/a', app)).searchParams.get('tl')).toBe(tl);
    });

    it('opens the article through the screen handler', async () => {
        await mount('de');
        fireEvent.press(screen.getByTestId('detail-read-publisher'));
        expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/story');
    });

    // The detail page warms the translate model's key for the page the reader may open next (owner).
    it.each([
        ['de', 'hybrid', 'CLOUD', 1],
        ['en', 'hybrid', 'CLOUD', 0],
        [null, 'hybrid', 'CLOUD', 0],
        ['de', 'device', 'CLOUD', 0],
        ['de', 'hybrid', 'ON_DEVICE', 0],
    ] as const)('%p in %p mode with %p processing fetches the translate key %p times', async (lang, mode, processing, calls) => {
        mockBrowserMode = mode;
        mockProcessingMode = processing;
        await mount(lang);
        expect(mockAttest).toHaveBeenCalledTimes(calls);
        if (calls) expect(mockAttest.mock.calls[0][0]).toMatchObject({ id: expect.stringContaining('qwen4') });
    });
});
