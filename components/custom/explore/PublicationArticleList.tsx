// A followed publication's Explore page (`pub:<id>`): the publication page's Latest list and query
// (`usePublicationArticles`, NEWEST, the on-device list when offline), as World's compact rows. Wired like
// ScopeArticleList: the FlatList is always rendered (react-native-screens walks `subviews[0]`), scroll ticks
// and the tab header's handler are composed on the UI thread, the tab re-tap reaches it through
// usePageScrollTarget, and it paginates only while active. No link to the full publication page: each row's
// publication name opens it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, type ListRenderItem } from 'react-native';
import Animated, { runOnJS, useAnimatedScrollHandler, useComposedEventHandler, useSharedValue } from 'react-native-reanimated';

import { ArticleStandaloneCompactCard } from '@/components/custom/cards/ArticleStandaloneCompactCard';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { usePublicationArticles } from '@/lib/hooks/use-publication-articles';
import { useOpenArticle } from '@/lib/hooks/use-open-article';
import { articleHref } from '@/lib/navigation/article-href';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

interface Props {
    readonly publisherId: string;
    readonly sourceNames?: readonly string[];
    readonly active: boolean;
    readonly headerHeight: number;
    readonly scrollHandler?: ReturnType<typeof useAnimatedScrollHandler>;
    readonly bottomClearance: number;
}

export default function PublicationArticleList({ publisherId, sourceNames, active, headerHeight, scrollHandler, bottomClearance }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    const openArticle = useOpenArticle();
    const { articles, state, loadMoreState, hasMore, refreshing, loadMore, refresh } = usePublicationArticles(publisherId, 'NEWEST', { sourceNames });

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

    const renderItem: ListRenderItem<NewsArticle> = useCallback(
        ({ item }) => (
            <ArticleStandaloneCompactCard
                article={item}
                onPress={() => openArticle({ articleId: item._id })}
                zoomHref={articleHref({ articleId: item._id })}
                subjectExtras={{ origin: 'article', surface: 'explore' }}
            />
        ),
        [openArticle],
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
                    {t('publicationPage.noLatest')}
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
            testID={`explore-pub-list-${publisherId}`}
            data={articles}
            renderItem={renderItem}
            keyExtractor={(item, index) => item._id || `article-${index}`}
            contentInsetAdjustmentBehavior="never"
            contentContainerStyle={{
                paddingHorizontal: PAGE_SIDE_INSET,
                paddingTop: headerHeight + PAGE_CONTENT_GAP,
                paddingBottom: bottomClearance,
                flexGrow: 1,
            }}
            refreshControl={
                <RefreshControl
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
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
        />
    );
}
