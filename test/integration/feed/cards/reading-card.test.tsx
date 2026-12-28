// An article card says "Mera is reading" only for the row the live run is reading.
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import ArticleSuggestionCard from '@/components/custom/cards/ArticleSuggestionCard';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import i18n from '@/lib/i18n';
import { initI18nEn } from '@/test/helpers';

const ID = 'a0000000000000000000000a';
const suggestion = {
    _id: ID,
    articleId: ID,
    clusters: [],
    status: ArticleSuggestionStatus.Unscored,
    relevance: 0,
    reason: '',
    title_en: 'English headline',
    createdAt: '2026-12-25T00:00:00.000Z',
    firstPubDate: '2026-12-25T00:00:00.000Z',
    userTopicIds: [],
} as unknown as ForYouSuggestion;

jest.setTimeout(60_000);

beforeAll(initI18nEn);
afterEach(() => useForYouStore.setState({ relevanceRun: null }));

it('swaps the not-read line for the reading line and back', async () => {
    const notRead = i18n.t('feed.notRead.line');
    const reading = i18n.t('onboarding.v2.news.reading');
    await render(<ArticleSuggestionCard suggestion={suggestion} onPress={() => {}} />);
    expect(screen.getByText(notRead)).toBeTruthy();

    await act(async () =>
        useForYouStore.setState({ relevanceRun: { runKey: 'r1', total: new Set([ID]), known: new Set(), reading: new Set([ID]) } }),
    );
    expect(screen.getByText(reading)).toBeTruthy();
    expect(screen.queryByText(notRead)).toBeNull();

    await act(async () => useForYouStore.setState({ relevanceRun: null }));
    expect(screen.getByText(notRead)).toBeTruthy();
});
