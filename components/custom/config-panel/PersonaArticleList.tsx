import { ArticleStandaloneCompactCard } from '@/components/custom/cards/ArticleStandaloneCompactCard';
import { shownStories, storiesPerTopic } from '@/components/custom/facts/fact-page-model';
import { useFactRows } from '@/components/custom/facts/use-fact-rows';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useIsFocusedSafe } from '@/lib/hooks/use-is-focused-safe';
import { useOpenArticle } from '@/lib/hooks/use-open-article';
import { articleHref } from '@/lib/navigation/article-href';
import type { FactRowGroup } from '@/lib/stores/fact-rows-selector';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/lib/theme/tokens';
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, ListRenderItem } from 'react-native';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from './DrillDownHeader';

interface PersonaArticleListProps {
    readonly topicTexts: string[];
    /** The fact and topic whose row was tapped. */
    readonly factId?: string;
    readonly topicId?: string;
    readonly factStatement?: string;
    readonly onBack: () => void;
}

const toNewsArticle = (s: ForYouSuggestion) => ({
    _id: s.articleId,
    title_en_internal_only: s.title_en,
    title: s.title_original ?? s.title_en ?? '',
    pubDate: s.firstPubDate,
    image_url: s.image_url,
    publicationSource: s.publication_name
        ? { publication_name: s.publication_name, country_code: s.country_code }
        : null,
    source_uri: s.article_url,
    original_language_code: s.language_code,
    clusterConfidence: null,
});

const PersonaArticleList: React.FC<PersonaArticleListProps> = ({ topicTexts, factId, topicId, factStatement, onBack }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const factRows = useFactRows(factId ?? '', useIsFocusedSafe());
    const liveCtx = useUserGeoLanguageContext();
    // The topic row's own stories and rule, so the list is as long as the row says.
    const stories = useMemo(() => {
        if (!factRows) return null;
        // A spot saved by an older build names no fact: every fact with the topic then.
        const groups = factId ? (factRows.rows.get(factId)?.groups ?? []) : [...factRows.rows.values()].flatMap((r) => r.groups);
        const shown = shownStories(groups, liveCtx);
        const ofTopic = storiesPerTopic(shown);
        const picked = new Set(topicTexts.flatMap((text) => ofTopic({ id: topicId, text })));
        return shown.filter((g) => picked.has(g));
    }, [factRows, liveCtx, factId, topicId, topicTexts]);

    // Opens the reason view when Mera scored this article (see use-open-article).
    // By `articleId`: a row's `_id` is the SUGGESTION's, which article-detail cannot find.
    const openArticle = useOpenArticle();
    const handleArticlePress = useCallback(
        (article: ForYouSuggestion) => {
            openArticle({ articleId: article.articleId });
        },
        [openArticle],
    );

    const renderItem: ListRenderItem<FactRowGroup> = useCallback(
        ({ item: { data } }) => (
            <ArticleStandaloneCompactCard
                article={toNewsArticle(data) as any}
                zoomHref={articleHref({ articleId: data.articleId })}
                onPress={() => handleArticlePress(data)}
                subjectExtras={{ surface: 'detail' }}
            />
        ),
        [handleArticlePress],
    );

    const keyExtractor = useCallback((item: FactRowGroup) => item.data._id, []);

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

            {stories === null ? (
                <Box className="flex-1 items-center justify-center">
                    <Spinner size="large" />
                </Box>
            ) : (
                <Appear style={{ flex: 1 }}>
                {stories.length === 0 ? (
                <VStack className="flex-1 items-center justify-center p-6" space="md">
                    <MaterialIcons name="article" size={48} color={colors.ink3} />
                    <Text size="md" className="text-ink-2 text-center">
                        {t('sources.noArticlesFound')}
                    </Text>
                </VStack>
            ) : (
                <FlatList
                    data={stories}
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
