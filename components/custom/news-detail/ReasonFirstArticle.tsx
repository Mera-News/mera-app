// The article screen a row's zoom Link opens (`preferReason`): the Link needs its route before the tap, so the
// lookup `openArticle` runs before its push runs here, after it, under the same deadline. A readable reason on
// the phone shows the suggestion screen; anything else shows the plain article screen, as `openArticle` would.
import ArticleDetailScreen from '@/components/custom/news-detail/ArticleDetailScreen';
import ArticleSuggestionScreen from '@/components/custom/news-detail/ArticleSuggestionScreen';
import { resolveReasonedSuggestionId } from '@/lib/hooks/use-open-article';
import { useColors } from '@/lib/theme/tokens';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

interface ReasonFirstArticleProps {
    articleId: string;
    stableClusterId?: string;
    trackedStoryId?: string;
    fromArticleId?: string;
    onBack: () => void;
    backIcon: 'back' | 'home';
}

export default function ReasonFirstArticle({ articleId, stableClusterId, trackedStoryId, fromArticleId, onBack, backIcon }: ReasonFirstArticleProps) {
    const c = useColors();
    // undefined while the lookup runs (at most its deadline); then the suggestion id, or null for none.
    const [suggestionId, setSuggestionId] = useState<string | null | undefined>(undefined);

    useEffect(() => {
        let live = true;
        void resolveReasonedSuggestionId(articleId).then((id) => {
            if (live) setSuggestionId(id);
        });
        return () => {
            live = false;
        };
    }, [articleId]);

    if (suggestionId === undefined) return <View testID="reason-first-pending" style={{ flex: 1, backgroundColor: c.surface }} />;
    if (suggestionId) {
        return (
            <ArticleSuggestionScreen
                key={suggestionId}
                articleSuggestionId={suggestionId}
                trackedStoryId={trackedStoryId}
                onBack={onBack}
                backIcon={backIcon}
                fromArticleId={fromArticleId}
            />
        );
    }
    return (
        <ArticleDetailScreen
            key={articleId}
            articleId={articleId}
            stableClusterId={stableClusterId}
            trackedStoryId={trackedStoryId}
            onBack={onBack}
            backIcon={backIcon}
            fromArticleId={fromArticleId}
        />
    );
}
