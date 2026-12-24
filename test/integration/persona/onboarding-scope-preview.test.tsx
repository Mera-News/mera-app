// Onboarding's World and country pages: the World tab's own list (ScopeArticleList) in preview mode.
// Real: the list, its hook, ArticleService, Apollo, the cards; the server is the mock backend.
// A card tap shows the "read these once you're in the app" toast and never leaves the route. The preview
// card's own contract (no menu, settles once, hang) is the World list's test (feed/world/scope-list-preview).
import React from 'react';
import { StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ScopePreview from '@/components/custom/onboarding/parts/ScopePreview';
import { __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import { flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { toastManager } from '@/lib/toast-manager';
import { graphql, initI18nEn, mockGql, server } from '@/test/helpers';
import { articlesForCountry, newsArticle, stableClusterId } from '@/test/mock-backend/fixtures/articles';

jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);

beforeAll(initI18nEn);
beforeEach(() => {
    // The Places read (useWorldPages) runs on focus; the integration setup makes useFocusEffect a no-op.
    jest.mocked(useFocusEffect).mockImplementation((cb) => React.useEffect(cb, [cb]));
    __resetExploreWindowSupport();
    __resetWorldTopicsSupport();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});
afterEach(async () => {
    // Unmount and write the remembered translations now, not on the 1.5 s timer after the file ends
    // (that timer fired into the next file in the worker).
    cleanup();
    await waitFor(() => {
        const q = getTranslationQueueStats();
        expect(q.pending + q.inFlight).toBe(0);
    });
    await act(async () => {});
    useAppLanguageStore.setState({ appLanguage: 'en' });
    await flushTranslationCacheWrites();
    jest.restoreAllMocks();
});

const open = (country: string | null, onSettled = jest.fn()) =>
    render(<ScopePreview country={country} onSettled={onSettled} testID="p" />);

/** One World answer holding `article` (the shape getWorldHeadlines selects). */
const oneHeadline = (article: ReturnType<typeof newsArticle>) => {
    const a = articlesForCountry(null)[0];
    return mockGql(/^GetWorldHeadlines/, () => ({
        worldHeadlines: {
            __typename: 'WorldHeadlinesResponse',
            headlines: [{ __typename: 'TopHeadline', stableClusterId: stableClusterId(a), clusterSize: 1, publisherCount: 1, article }],
            pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
            editionBuiltAt: new Date().toISOString(),
            facets: [],
        },
    }));
};
const fixtureArticle = () => newsArticle(articlesForCountry(null)[0], { origin: 'http://localhost', now: Date.now() });

it('the world page is the World list, headed by the heading sentence alone', async () => {
    const onSettled = jest.fn();
    await open(null, onSettled);
    expect(screen.getByTestId('explore-list')).toBeTruthy();
    expect(screen.queryByText("Here's how your news will look.")).toBeNull();
    // One margin with the question pages.
    expect(StyleSheet.flatten(screen.getByTestId('explore-list').props.contentContainerStyle)).toMatchObject({ paddingHorizontal: 20 });
    const heading = screen.getByText('A few headlines from around the world');
    expect(heading.props.accessibilityRole).toBe('header');
    expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ fontSize: 26, lineHeight: 37, fontWeight: '700' });
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith('ready'));
    expect(onSettled).toHaveBeenCalledTimes(1);
});

it('the country page asks for that country and has the short heading', async () => {
    const asked: Record<string, unknown>[] = [];
    server.use(
        graphql.operation(({ variables }) => {
            asked.push(variables);
            return undefined;
        }),
    );
    await open('NL');
    expect(screen.getByText('A few headlines')).toBeTruthy();
    await waitFor(() => expect(asked.some((v) => v.countryCode === 'NLD')).toBe(true));
});

it('a card tap shows the toast and opens nothing; a preview card has no menu', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    const push = jest.spyOn(router, 'push');
    const article = { ...fixtureArticle(), title: 'Dutch cabinet falls', title_en: 'Dutch cabinet falls', title_en_internal_only: 'Dutch cabinet falls' };
    server.use(oneHeadline(article));
    await open(null);
    await fireEvent.press(await screen.findByText('Dutch cabinet falls'));
    expect(info).toHaveBeenCalledWith("You can read this & more once you've completed onboarding.");
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByTestId('compact-card-more')).toBeNull();
});

// What getWorldHeadlines really returns for a non-English story: the original title, the English one
// as title_en_internal_only, and no title_en. The card must translate from the English title.
it('an Odia headline reads from its English title, never the Odia one', async () => {
    const odia = 'ଓଡ଼ିଶାରେ ବନ୍ୟା';
    useAppLanguageStore.setState({ appLanguage: 'hi' });
    useAppLanguageStore.getState().cacheTranslation('Floods in Odisha', 'ओडिशा में बाढ़', { forLanguage: 'hi', source: 'en' });
    server.use(oneHeadline({ ...fixtureArticle(), title: odia, title_en: null, title_en_internal_only: 'Floods in Odisha', original_language_code: 'or' } as never));
    await open(null);
    expect(await screen.findByText('ओडिशा में बाढ़')).toBeTruthy();
    expect(screen.queryByText(odia)).toBeNull();
});
