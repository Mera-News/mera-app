// A town's Explore page: the town's stories, then its province's, each under its own name. The list is
// the publication page's (`ArticleList`) over a place port, with nothing on the device to show offline.
// A place is never stored with a user: it stays out of testIDs, logs and reports.
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ArticleList, type ListProps } from '@/components/custom/explore/PublicationArticleList';
import { localizedCountryName } from '@/components/custom/publication-preferences/country-search';
import { ArticleService, type PlacedArticle } from '@/lib/article-service';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { foldedName, namedRegion } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { makeUsePublicationArticles } from '@/lib/hooks/use-publication-articles';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useNetworkStore } from '@/lib/stores/network-store';

type Props = ListProps & { readonly place: ExplorePlace };

const makeUsePlaceArticles = (place: ExplorePlace) =>
    makeUsePublicationArticles({
        fetchPage: async (_id, _order, after, first) => ({
            ...(await ArticleService.getArticlesForPlace(place, { after, first })),
            orderApplied: true,
            itemCursors: [],
        }),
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
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const country = localizedCountryName(alpha2ToAlpha3(place.countryCode) ?? place.countryCode, appLanguage);
    const [usePlaceArticles] = useState(() => makeUsePlaceArticles(place));
    // The pager mounts the neighbours too: nothing is sent until this page is the one on screen.
    const [seen, setSeen] = useState(rest.active);
    if (rest.active && !seen) setSeen(true);
    const result = usePlaceArticles(seen ? explorePlaceId(place) : null, 'NEWEST');
    const headingOf = useCallback(
        (item: PlacedArticle, previous: PlacedArticle | null) => {
            if (item.placeLevel === previous?.placeLevel) return null;
            if (item.placeLevel === 'CITY') return place.city;
            // A province named like its town needs no second title.
            if (!place.region || foldedName(place.region) === foldedName(place.city)) return null;
            // A province known only by a code is titled with its country.
            return namedRegion(place.region) ?? country;
        },
        [place.city, place.region, country],
    );
    return (
        <ArticleList
            result={result}
            testID="explore-place-list"
            headingOf={headingOf}
            emptyText={t('world.emptyWindowWorld', { hours: 48 })}
            {...rest}
        />
    );
}
