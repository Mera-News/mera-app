// The read block: one Read on <publication> pill, opened by the screen's handler.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import ReadTranslateActions from '@/components/custom/news-detail/ReadTranslateActions';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/stores/app-language-store', () => ({ useAppLanguage: () => 'en' }));
jest.mock('@/lib/stores/publication-display-store', () => ({ useDisplayPublication: (name: string) => name }));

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
    it.each([null, 'de', 'en'])('shows only the publisher pill for language %p', async (lang) => {
        await mount(lang);
        expect(screen.getByTestId('detail-read-publisher').props.accessibilityLabel).toBe('Read on Example News');
        expect(screen.queryByTestId('detail-read-google-translate')).toBeNull();
        expect(screen.queryByTestId('detail-how-to-translate')).toBeNull();
        expect(screen.queryByTestId('detail-about-translation')).toBeNull();
    });

    it('opens the article through the screen handler', async () => {
        await mount('de');
        fireEvent.press(screen.getByTestId('detail-read-publisher'));
        expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/story');
    });
});
