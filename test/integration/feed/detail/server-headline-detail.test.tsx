// The article page holds the title it opened with; Show original goes there and back.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ArticleSuggestionContainer } from '@/components/custom/ArticleSuggestionContainer';
import { resetHeadlineTitles, setHeadlineTitles } from '@/lib/headline-titles/headline-title-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

const ID = 'a0000000000000000000000a';
const article = { _id: ID, title_en_internal_only: 'English headline', title: 'Nederlandse kop', original_language_code: 'nl' } as never;
const land = (title: string) => act(async () => setHeadlineTitles('de', { [ID]: title }));
const Page = () => <ArticleSuggestionContainer variant="screen" article={article} />;

beforeAll(initI18nEn);
beforeEach(() => {
    resetHeadlineTitles();
    useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map(), pending: new Set() });
});

it('changes nothing while open, and shows the server title on the next visit', async () => {
    const first = await render(<Page />);
    await land('Server Titel');
    expect(screen.getByText('English headline')).toBeTruthy();
    expect(screen.queryByText('Server Titel')).toBeNull();
    await first.unmount();
    await render(<Page />);
    expect(screen.getByText('Server Titel')).toBeTruthy();
});

it('shows the original and goes back to the server title', async () => {
    await land('Server Titel');
    await render(<Page />);
    await act(async () => fireEvent.press(screen.getByText('Show original')));
    expect(screen.getByText('Nederlandse kop')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Show translation')));
    expect(screen.getByText('Server Titel')).toBeTruthy();
});
