import { ArticleStandaloneCompactCard } from '@/components/custom/cards/ArticleStandaloneCompactCard';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import {
  getArticleSuggestionsByTopicTexts,
} from '@/lib/database/services/article-suggestion-reads';
import type ArticleSuggestion from '@/lib/database/models/ArticleSuggestion';
import { useOpenArticle } from '@/lib/hooks/use-open-article';
import { articleHref } from '@/lib/navigation/article-href';
import logger from '@/lib/logger';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/lib/theme/tokens';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, ListRenderItem } from 'react-native';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from './DrillDownHeader';

interface PersonaArticleListProps {
    readonly topicTexts: string[];
    readonly factStatement?: string;
    readonly onBack: () => void;
}

const toNewsArticle = (s: ArticleSuggestion) => ({
    _id: s.articleId,
    title_en_internal_only: s.titleEn ?? null,
    title: s.titleOriginal ?? s.titleEn ?? '',
    pubDate: s.firstPubDate ?? null,
    image_url: s.imageUrl ?? null,
    publicationSource: s.publicationName
        ? { publication_name: s.publicationName, country_code: s.countryCode ?? null }
        : null,
    source_uri: s.articleUrl ?? null,
    original_language_code: s.languageCode ?? null,
    clusterConfidence: null,
});

const PersonaArticleList: React.FC<PersonaArticleListProps> = ({ topicTexts, factStatement, onBack }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const [articles, setArticles] = useState<ArticleSuggestion[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const hasFetched = useRef(false);

    useEffect(() => {
        if (topicTexts.length > 0 && !hasFetched.current) {
            hasFetched.current = true;
            loadArticles();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [topicTexts]);

    const loadArticles = async () => {
        try {
            setIsLoading(true);
            const suggestions = await getArticleSuggestionsByTopicTexts(topicTexts);
            setArticles(suggestions);
        } catch (error) {
            logger.captureException(error, {
                tags: { screen: 'PersonaArticleList', method: 'loadArticles' },
                extra: { count: topicTexts.length },
            });
        } finally {
            setIsLoading(false);
        }
    };

    // Opens the reason view when Mera scored this article (see use-open-article).
    //
    // `article.articleId`, NOT `article.id`: rows here are ArticleSuggestion
    // MODELS whose WatermelonDB `id` is the server SUGGESTION `_id` (see the
    // model docstring). This handler previously passed that suggestion id as
    // article-detail's `articleId`, so its `getArticleById` lookup could only
    // ever miss — every tap on this list landed on "article unavailable" while
    // online. Both branches need the real article id, so it is fixed here.
    const openArticle = useOpenArticle();
    const handleArticlePress = useCallback(
        (article: ArticleSuggestion) => {
            openArticle({ articleId: article.articleId });
        },
        [openArticle],
    );

    const renderItem: ListRenderItem<ArticleSuggestion> = useCallback(
        ({ item }) => (
            <ArticleStandaloneCompactCard
                article={toNewsArticle(item) as any}
                zoomHref={articleHref({ articleId: item.articleId })}
                onPress={() => handleArticlePress(item)}
                subjectExtras={{ surface: 'detail' }}
            />
        ),
        [handleArticlePress],
    );

    const keyExtractor = useCallback(
        (item: ArticleSuggestion, index: number) => item.id || `article-${index}`,
        [],
    );

    return (
        <Box className="flex-1">
            <DrillDownHeader
                title={topicTexts[0] ?? t('common.articles')}
                titleContent={factStatement ? (
                    <TranslatableDynamic
                        text={factStatement}
                        size="lg"
                        className="text-ink font-semibold"
                        numberOfLines={0}
                    />
                ) : undefined}
                onBack={onBack}
            />

            {isLoading ? (
                <Box className="flex-1 items-center justify-center">
                    <Spinner size="large" />
                </Box>
            ) : (
                <Appear style={{ flex: 1 }}>
                {articles.length === 0 ? (
                <VStack className="flex-1 items-center justify-center p-6" space="md">
                    <MaterialIcons name="article" size={48} color={colors.ink3} />
                    <Text size="md" className="text-ink-2 text-center">
                        {t('sources.noArticlesFound')}
                    </Text>
                </VStack>
            ) : (
                <FlatList
                    data={articles}
                    renderItem={renderItem}
                    keyExtractor={keyExtractor}
                    contentContainerStyle={{ padding: 16, paddingTop: SUBPAGE_TOP_GAP, paddingBottom: 20 }}
                    showsVerticalScrollIndicator={false}
                    onScroll={notifyScrollTick}
                    scrollEventThrottle={16}
                />
                )}
                </Appear>
            )}
        </Box>
    );
};

export default PersonaArticleList;
