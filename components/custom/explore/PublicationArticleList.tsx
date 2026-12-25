// A followed publication's Explore page (`pub:<id>`): the publication page's list and query
// (`usePublicationArticles`, Latest or Headlines per the page's sort chip, the on-device list when offline),
// as World's compact rows. `CountryLatestList` is the same list for a country page's Latest
// (`articlesForCountry(order: NEWEST)`, nothing on the device to show offline). Wired like
// ScopeArticleList: the FlatList is always rendered (react-native-screens walks `subviews[0]`), scroll ticks
// and the tab header's handler are composed on the UI thread, the tab re-tap reaches it through
// usePageScrollTarget, and it paginates only while active. No link to the full publication page: each row's
// publication name opens it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, StyleSheet, View, type ListRenderItem } from 'react-native';
import Animated, { runOnJS, useAnimatedScrollHandler, useComposedEventHandler, useSharedValue } from 'react-native-reanimated';

import { ArticleStandaloneCompactCard } from '@/components/custom/cards/ArticleStandaloneCompactCard';
import type { ScopeListStatus } from '@/components/custom/explore/ScopeArticleList';
import { HUNG_LOAD_MS } from '@/components/custom/explore/useScopeArticleList';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET, PAGE_TITLE_GAP } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { ArticleService } from '@/lib/article-service';
import {
    makeUsePublicationArticles,
    usePublicationArticles,
    type PublicationArticlesResult,
    type PublisherArticleOrder,
} from '@/lib/hooks/use-publication-articles';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useOpenArticle } from '@/lib/hooks/use-open-article';
import { articleHref } from '@/lib/navigation/article-href';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

export interface ListProps {
    readonly active: boolean;
    readonly headerHeight: number;
    readonly scrollHandler?: ReturnType<typeof useAnimatedScrollHandler>;
    readonly bottomClearance: number;
    /** Above the rows, inside the list header (the sort chip). Hidden once the server ignored the order. */
    readonly leading?: React.ReactNode;
    /** Told when the list becomes the visible page. */
    readonly onActive?: () => void;
    /** Told once when the server answered without applying the asked order (an older server). */
    readonly onOrderIgnored?: () => void;
    /** The list's side margins. Default: the tab pages' inset. */
    readonly sideInset?: number;
    /** Preview mode (setup): every card renders with `preview` and a tap calls this instead of
     *  opening the article; no pull to refresh. */
    readonly onPreviewPress?: () => void;
    /** Called once per mount when the first load settles: rows, none, failed (or hung past
     *  HUNG_LOAD_MS), or no device link. */
    readonly onSettled?: (status: ScopeListStatus) => void;
}

interface Props extends ListProps {
    readonly publisherId: string;
    readonly sourceNames?: readonly string[];
    readonly order?: PublisherArticleOrder;
}

export default function PublicationArticleList({ publisherId, sourceNames, order = 'NEWEST', ...rest }: Props) {
    const result = usePublicationArticles(publisherId, order, { sourceNames });
    return <ArticleList result={result} testID={`explore-pub-list-${publisherId}`} {...rest} />;
}

// The country port: the publisher hook with articlesForCountry and no on-device list.
const useCountryArticles = makeUsePublicationArticles({
    fetchPage: (alpha3, order, after, first) => ArticleService.getArticlesForCountry(alpha3, { order, after, first }),
    loadLocal: async () => [],
    isOffline: () => useNetworkStore.getState().isConnected === false,
    onReconnect: (listener) =>
        useNetworkStore.subscribe((s, prev) => {
            if (s.isConnected === true && prev.isConnected === false) listener();
        }),
});

/** A country page's Latest: `alpha3` is the scope's alpha-3 code. */
export function CountryLatestList({ alpha3, ...rest }: ListProps & { readonly alpha3: string }) {
    const result = useCountryArticles(alpha3, 'NEWEST');
    return <ArticleList result={result} testID={`explore-country-latest-${alpha3}`} {...rest} />;
}

export function ArticleList<T extends NewsArticle = NewsArticle>({
    result,
    testID,
    active,
    headerHeight,
    scrollHandler,
    bottomClearance,
    leading,
    onActive,
    onOrderIgnored,
    sideInset = PAGE_SIDE_INSET,
    onPreviewPress,
    onSettled,
    headingOf,
    emptyText,
}: ListProps & {
    readonly result: PublicationArticlesResult;
    readonly testID: string;
    /** A part title to draw above this row, or null. */
    readonly headingOf?: (item: T, previous: T | null) => string | null;
    /** Instead of "no latest news". */
    readonly emptyText?: string;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const openArticle = useOpenArticle();
    const { articles, state, loadMoreState, hasMore, refreshing, loadMore, refresh, orderApplied } = result;
    useEffect(() => {
        if (active) onActive?.();
    }, [active, onActive]);
    useEffect(() => {
        if (!orderApplied) onOrderIgnored?.();
    }, [orderApplied, onOrderIgnored]);

    const [hung, setHung] = useState(false);
    const loading = state === 'loading' || state === 'idle';
    useEffect(() => {
        if (!onSettled || !loading) return;
        const id = setTimeout(() => setHung(true), HUNG_LOAD_MS);
        return () => clearTimeout(id);
    }, [onSettled, loading]);
    const settledRef = useRef(false);
    useEffect(() => {
        if (settledRef.current || !onSettled || (loading && !hung)) return;
        settledRef.current = true;
        onSettled(articles.length > 0 ? 'ready' : state === 'offline' ? 'offline' : state === 'ready' ? 'empty' : 'error');
    }, [onSettled, loading, hung, articles.length, state]);

    const listRef = useRef<Animated.FlatList<NewsArticle>>(null);
    const offset = useSharedValue(0);
    usePageScrollTarget(listRef, { getOffset: () => offset.value, onRefresh: () => void refresh(), isRefreshing: refreshing });
    const tick = useAnimatedScrollHandler({
        onScroll: (e) => {
            runOnJS(notifyScrollTick)();
            offset.value = e.contentOffset.y;
        },
    });
    const onScroll = useComposedEventHandler([scrollHandler ?? null, tick]);

    // Only a titled list reads its neighbours: any other keeps one row drawer as pages load.
    const titled = headingOf ? articles : null;
    const renderItem: ListRenderItem<NewsArticle> = useCallback(
        ({ item, index }) => {
            const card = (
                <ArticleStandaloneCompactCard
                    article={item}
                    preview={!!onPreviewPress}
                    onPress={onPreviewPress ?? (() => openArticle({ articleId: item._id }))}
                    zoomHref={onPreviewPress ? undefined : articleHref({ articleId: item._id })}
                    subjectExtras={{ origin: 'article', surface: 'explore' }}
                />
            );
            const heading = headingOf?.(item as T, (titled?.[index - 1] as T | undefined) ?? null);
            if (!heading) return card;
            return (
                <>
                    <Text style={[styles.heading, { color: colors.ink3 }]} accessibilityRole="header">
                        {heading}
                    </Text>
                    {card}
                </>
            );
        },
        [openArticle, onPreviewPress, headingOf, titled, colors],
    );

    const empty =
        state === 'loading' || state === 'idle' ? (
            <Box className="items-center py-10" testID="explore-pub-loading">
                <Spinner size="small" />
            </Box>
        ) : state === 'error' ? (
            <VStack className="items-center py-16 p-6" space="md" testID="explore-pub-error">
                <Text size="md" className="text-ink-2 text-center">
                    {t('publicationPage.newsLoadError')}
                </Text>
                <Button variant="outline" size="sm" onPress={() => void refresh()} testID="explore-pub-retry">
                    <ButtonText>{t('common.retry')}</ButtonText>
                </Button>
            </VStack>
        ) : (
            <VStack className="items-center py-16 p-6" space="md" testID="explore-pub-empty">
                <MaterialIcons name="article" size={48} color={colors.ink3} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                <Text size="md" className="text-ink-2 text-center">
                    {state === 'offline' ? t('world.offline') : (emptyText ?? t('publicationPage.noLatest'))}
                </Text>
            </VStack>
        );

    const footer =
        loadMoreState === 'loading' ? (
            <Box className="items-center py-4">
                <Spinner size="small" />
            </Box>
        ) : loadMoreState === 'error' ? (
            <Box className="items-center py-4">
                <Button variant="outline" size="sm" onPress={loadMore} testID="explore-pub-more-retry">
                    <ButtonText>{t('common.retry')}</ButtonText>
                </Button>
            </Box>
        ) : undefined;

    return (
        <Animated.FlatList
            ref={listRef}
            testID={testID}
            data={articles}
            renderItem={renderItem}
            keyExtractor={(item, index) => item._id || `article-${index}`}
            contentInsetAdjustmentBehavior="never"
            contentContainerStyle={{
                paddingHorizontal: sideInset,
                paddingTop: headerHeight + PAGE_CONTENT_GAP,
                paddingBottom: bottomClearance,
                flexGrow: 1,
            }}
            refreshControl={
                onPreviewPress ? undefined : <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => void refresh()}
                    tintColor={colors.accent}
                    colors={[colors.accent]}
                    progressViewOffset={headerHeight}
                />
            }
            showsVerticalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            onEndReached={active && hasMore ? loadMore : undefined}
            onEndReachedThreshold={0.5}
            onContentSizeChange={notifyScrollTick}
            ListHeaderComponent={leading && orderApplied ? <View style={{ marginBottom: PAGE_TITLE_GAP }}>{leading}</View> : undefined}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
        />
    );
}

// As the Explore setup sheet's heading.
const styles = StyleSheet.create({
    heading: { fontSize: 14, lineHeight: 20, fontWeight: '600', marginTop: 22, marginBottom: 2 },
});
