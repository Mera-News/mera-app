// The article page's ••• menu offers Read on Google Translate for an article in another language (owner),
// except where the read block already shows it as a pill (a language this phone cannot translate, while pages
// translate on the phone).
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ArticleFeedbackPrompt } from '@/components/custom/ArticleFeedbackPrompt';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { initI18nEn } from '@/test/helpers';
import { newsArticle } from './seed';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
            visible ? <View>{children}</View> : null,
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));
import * as WebBrowser from 'expo-web-browser';

const article = newsArticle('art-gt', { title_en_internal_only: 'Headline', title: 'Headline' });
const openMenu = async (sourceLanguage: string | null) => {
    await render(
        <ArticleFeedbackPrompt
            articleId="art-gt"
            title="Headline"
            article={article}
            share={{ url: 'https://example.com/story', titleEnglish: 'Headline' }}
            googleTranslate={{ articleUrl: 'https://example.com/story', sourceLanguage }}
        />,
    );
    fireEvent.press(screen.getByTestId('card-action-more'));
};

beforeAll(initI18nEn);
beforeEach(() => {
    jest.clearAllMocks();
    useAppLanguageStore.setState({ appLanguage: 'en' });
    useBrowserSettingsStore.setState({ translationMode: 'cloud' });
});

it('offers it for an article in another language and opens Google Translate on the referred article', async () => {
    await openMenu('de');
    fireEvent.press(await screen.findByTestId('menu-google-translate'));
    await waitFor(() => expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(1));
    const url = new URL((WebBrowser.openBrowserAsync as jest.Mock).mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('https://translate.google.com/translate');
    expect(url.searchParams.get('tl')).toBe('en');
    expect(url.searchParams.get('u')).toMatch(/^https:\/\/example\.com\/story\?.*utm_source=/);
});

// 'en': nothing to translate.
it('does not offer it for an article in the app language', async () => {
    await openMenu('en');
    await screen.findByTestId('card-action-track');
    expect(screen.queryByTestId('menu-google-translate')).toBeNull();
});

// 'pa' has no phone model: in Private cloud there is no pill, so the menu offers it.
it('offers it for a language the phone cannot translate when pages translate in Private cloud', async () => {
    await openMenu('pa');
    expect(await screen.findByTestId('menu-google-translate')).toBeTruthy();
});

// On the phone, the read block's pill already offers it.
it('does not offer it for a language the phone cannot translate when pages translate on the phone', async () => {
    useBrowserSettingsStore.setState({ translationMode: 'device' });
    await openMenu('pa');
    await screen.findByTestId('card-action-track');
    expect(screen.queryByTestId('menu-google-translate')).toBeNull();
});
