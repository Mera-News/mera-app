import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { articleHref } from '@/lib/navigation/article-href';
import { router } from 'expo-router';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsSearchHit } from '@/lib/generated/graphql-types';
import type { NewsSearchErrorKind } from '@/lib/news-search/search-news-service';
import type { NewsSearchMore, NewsSearchStatus } from '@/lib/news-search/use-news-search';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { ListRenderItem } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/lib/theme/tokens';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { MERA_BUTTON_BAR_GAP, MERA_BUTTON_SIZE } from '@/lib/navigation/tab-bar';
import { notifyScrollTick } from '@/lib/visibility-tick';

interface ExploreSearchResultsProps {
    readonly status: NewsSearchStatus;
    readonly hits: NewsSearchHit[];
    readonly errorKind: NewsSearchErrorKind | null;
    readonly onRetry: () => void;
    /** The page after `hits`, asked for as the reader nears the end. */
    readonly more: NewsSearchMore;
    readonly onLoadMore: () => void;
    readonly onRetryMore: () => void;
    /** No device link: the idle and error states say so instead. */
    readonly offline?: boolean;
}

/**
 * The full-screen Search route's results (`components/custom/world/SearchScreen`).
 *
 * Rendered purely off `useNewsSearch`'s status:
 *   - 'idle'    → nothing typed yet, or below the server's 2-char floor:
 *                 what search covers (or, offline, that it needs a link).
 *   - 'loading' → debounce settled, fetch in flight.
 *   - 'error'   → 402 (`not-subscribed`) gets its own "needs a plan" message
 *                 + a paywall entry point; anything else is a generic retry.
 *   - 'success' with zero hits → a gentle empty state — `searchNews` covers the
 *     last 48h, not the full archive, so "no articles found" would overstate
 *     what was actually searched.
 *   - 'success' with hits → one compact row each. The next page is asked for
 *     near the end and arrives under them; `more` is the footer's state.
 */
const ExploreSearchResults: React.FC<ExploreSearchResultsProps> = ({
    status,
    hits,
    errorKind,
    onRetry,
    more,
    onLoadMore,
    onRetryMore,
    offline = false,
}) => {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const { scrollHandler } = useCollapsibleHeader();

    const handleSeePlans = useCallback(() => {
        router.push('/logged-in/preferences/manage-subscription');
    }, []);

    const renderItem: ListRenderItem<NewsSearchHit> = useCallback(
        ({ item }) => (
            <ArticleCompactCardBase
                testID={`explore-search-result-${item._id}`}
                articleId={item._id}
                imageUrl={item.image_url}
                titleEnglish={item.title_en}
                pubDate={item.pubDate}
                countryCode={alpha2ToAlpha3(item.country_code)}
                publicationName={item.publication_name}
                zoomHref={articleHref({ articleId: item._id })}
            />
        ),
        [],
    );

    const keyExtractor = useCallback((item: NewsSearchHit) => item._id, []);

    if (status === 'idle') {
        return (
            <VStack testID="explore-search-idle" className="items-center justify-center py-16 p-6" space="md">
                <MaterialIcons
                    name={offline ? 'cloud-off' : 'search'}
                    size={40}
                    color={colors.ink3}
                    accessible={false}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                />
                <Text size="md" className="text-ink-2 text-center">
                    {offline ? t('world.offline') : t('world.search.empty')}
                </Text>
                {offline ? null : (
                    <Text size="sm" className="text-ink-3 text-center" testID="explore-search-privacy">
                        {t('world.search.privacy')}
                    </Text>
                )}
            </VStack>
        );
    }

    if (status === 'loading') {
        return (
            <Box testID="explore-search-loading" className="items-center justify-center py-20">
                <Spinner size="large" />
            </Box>
        );
    }

    if (status === 'error') {
        const isNotSubscribed = errorKind === 'not-subscribed';
        return (
            <Appear>
            <VStack
                testID="explore-search-error"
                className="items-center justify-center py-16 p-6"
                space="md"
            >
                <MaterialIcons name="error-outline" size={40} color={colors.ink3} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                <Text size="md" className="text-ink-2 text-center">
                    {isNotSubscribed
                        ? t('explore.searchNotSubscribed')
                        : offline
                          ? t('world.offline')
                          : t('world.search.errorRetry')}
                </Text>
                <Button
                    testID="explore-search-error-action"
                    variant="outline"
                    size="sm"
                    onPress={isNotSubscribed ? handleSeePlans : onRetry}
                >
                    <ButtonText>{isNotSubscribed ? t('freeTier.seePlans') : t('common.retry')}</ButtonText>
                </Button>
            </VStack>
            </Appear>
        );
    }

    // status === 'success'
    if (hits.length === 0) {
        return (
            // One plain line and what to try; the words stay in the field.
            <Appear>
            <VStack testID="explore-search-empty" className="items-center justify-center py-16 p-6" space="xs">
                <Text size="md" bold className="text-ink text-center">
                    {t('world.search.noMatch')}
                </Text>
                <Text size="sm" className="text-ink-2 text-center">
                    {t('world.search.noMatchTry')}
                </Text>
            </VStack>
            </Appear>
        );
    }

    return (
        // The whole list arrives once, after the spinner; its rows never animate.
        <Appear style={{ flex: 1 }}>
        <Animated.FlatList
            // Rows below the first screen ask for their translation only
            // when a scroll tick finds them on screen (lib/visibility-tick).
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            onContentSizeChange={notifyScrollTick}
            testID="explore-search-results"
            data={hits}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            onEndReached={onLoadMore}
            onEndReachedThreshold={1}
            ListFooterComponent={
                more === 'loading' ? (
                    <Box testID="explore-search-more-loading" className="items-center py-4">
                        <Spinner size="small" />
                    </Box>
                ) : more === 'error' ? (
                    <Box className="items-center py-4">
                        <Button testID="explore-search-more-retry" variant="outline" size="sm" onPress={onRetryMore}>
                            <ButtonText>{t('common.retry')}</ButtonText>
                        </Button>
                    </Box>
                ) : undefined
            }
            // The last row clears the Mera button (the article pages' rule).
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + MERA_BUTTON_BAR_GAP + MERA_BUTTON_SIZE + 12 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
        />
        </Appear>
    );
};

export default ExploreSearchResults;
