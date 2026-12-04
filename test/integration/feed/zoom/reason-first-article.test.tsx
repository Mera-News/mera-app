// A row's zoom Link opens the article route with preferReason: the screen shows Mera's reason (the suggestion
// screen) when the phone holds one, else the plain article screen, as openArticle decides before a push.
// Faked: the reason lookup (database edge) and the two screens (their own suites cover them).
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';
import ReasonFirstArticle from '@/components/custom/news-detail/ReasonFirstArticle';
import { articleHref, suggestionHref } from '@/lib/navigation/article-href';

const mockLookup = jest.fn<Promise<string | null>, [string]>();
jest.mock('@/lib/database/services/article-suggestion-reads', () => ({
  getReasonedSuggestionIdForArticle: (id: string) => mockLookup(id),
}));
jest.mock('@/lib/logger', () => ({ __esModule: true, default: { captureException: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/custom/news-detail/ArticleSuggestionScreen', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: (p: { articleSuggestionId: string; trackedStoryId?: string }) => <Text>{`suggestion ${p.articleSuggestionId} ${p.trackedStoryId ?? ''}`}</Text> };
});
jest.mock('@/components/custom/news-detail/ArticleDetailScreen', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: (p: { articleId: string; stableClusterId?: string }) => <Text>{`article ${p.articleId} ${p.stableClusterId ?? ''}`}</Text> };
});

const mount = () =>
  render(<ReasonFirstArticle articleId="a1" stableClusterId="c1" trackedStoryId="t1" onBack={() => {}} backIcon="back" />);

beforeEach(() => mockLookup.mockReset());

it('shows the suggestion screen when the phone holds a reason', async () => {
  mockLookup.mockResolvedValue('s1');
  await mount();
  expect(await screen.findByText('suggestion s1 t1')).toBeTruthy();
  expect(mockLookup).toHaveBeenCalledWith('a1');
});

it('shows the article screen when there is no reason', async () => {
  mockLookup.mockResolvedValue(null);
  await mount();
  expect(await screen.findByText('article a1 c1')).toBeTruthy();
});

it('shows the article screen when the lookup fails or misses its deadline', async () => {
  mockLookup.mockRejectedValue(new Error('db'));
  await mount();
  expect(await screen.findByText('article a1 c1')).toBeTruthy();

  jest.useFakeTimers();
  try {
    mockLookup.mockReturnValue(new Promise(() => undefined));
    await mount();
    expect(screen.getByTestId('reason-first-pending')).toBeTruthy();
    await act(async () => void (await jest.advanceTimersByTimeAsync(200)));
    expect(screen.getByText('article a1 c1')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('builds hrefs that carry only the params given', () => {
  expect(articleHref({ articleId: 'a1' })).toEqual({ pathname: '/logged-in/article-detail', params: { articleId: 'a1', preferReason: '1' } });
  expect(articleHref({ articleId: 'a1', stableClusterId: 'c1', trackedStoryId: null, from: 'a0' }).params).toEqual({
    articleId: 'a1', preferReason: '1', stableClusterId: 'c1', from: 'a0',
  });
  expect(suggestionHref({ suggestionId: 's1', trackedStoryId: 't1' })).toEqual({
    pathname: '/logged-in/suggestion-detail', params: { articleSuggestionId: 's1', trackedStoryId: 't1' },
  });
});
