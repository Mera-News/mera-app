// A town's or region's Explore page: its own stories only. The list is the publication page's
// (`ArticleList`) over a place port, with nothing on the device to show offline.
// A place is never stored with a user: it stays out of testIDs, logs and reports.
import React, { useState } from 'react';

import PlaceEmpty from '@/components/custom/explore/PlaceEmpty';
import { ArticleList, type ListProps } from '@/components/custom/explore/PublicationArticleList';
import { ArticleService } from '@/lib/article-service';
import { explorePlaceId, isRegion, type ExplorePlace } from '@/lib/explore/browse-places';
import { makeUsePublicationArticles } from '@/lib/hooks/use-publication-articles';
import { useNetworkStore } from '@/lib/stores/network-store';

type Props = ListProps & {
    readonly place: ExplorePlace;
};

const makeUsePlaceArticles = (place: ExplorePlace) =>
    makeUsePublicationArticles({
        fetchPage: async (_id, _order, after, first) => {
            const { articles, pageInfo } = await ArticleService.getArticlesForPlace(place, { after, first });
            // The server ends a town's list with its region's stories, for older apps: they have a tab here.
            const own = isRegion(place) ? articles : articles.filter((a) => a.placeLevel === 'CITY');
            return {
                articles: own,
                pageInfo: { ...pageInfo, hasNextPage: pageInfo.hasNextPage && own.length === articles.length },
                orderApplied: true,
                itemCursors: [],
            };
        },
        loadLocal: async () => [],
        isOffline: () => useNetworkStore.getState().isConnected === false,
        onReconnect: (listener) =>
            useNetworkStore.subscribe((s, prev) => {
                if (s.isConnected === true && prev.isConnected === false) listener();
            }),
    });

// Keyed by the place, so the port made at mount is always this place's.
export function PlaceArticleList(props: Props) {
    return <PlaceList key={explorePlaceId(props.place)} {...props} />;
}

function PlaceList({ place, ...rest }: Props) {
    const [usePlaceArticles] = useState(() => makeUsePlaceArticles(place));
    // The pager mounts the neighbours too: nothing is sent until this page is the one on screen.
    const [seen, setSeen] = useState(rest.active);
    if (rest.active && !seen) setSeen(true);
    const result = usePlaceArticles(seen ? explorePlaceId(place) : null, 'NEWEST');
    return <ArticleList result={result} testID="explore-place-list" emptyState={<PlaceEmpty active={rest.active} />} {...rest} />;
}
