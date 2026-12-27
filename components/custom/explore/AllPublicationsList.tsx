// The Publications side's first page: the newest stories of all the reader's publications by time
// (lib/explore/all-publications), in the publication page's list. No sort menu: this page is its own order.
import React, { useState } from 'react';

import { ArticleList, type ListProps } from '@/components/custom/explore/PublicationArticleList';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { ArticleService } from '@/lib/article-service';
import { keptAllPublicationsPages } from '@/lib/explore/all-publications';
import { defaultPublicationArticlesPorts, makeUsePublicationArticles } from '@/lib/hooks/use-publication-articles';

interface Props extends ListProps {
    readonly publications: readonly FollowablePublication[];
}

// Keyed by who is in it, whatever their order, so moving a tab loads nothing again.
export default function AllPublicationsList(props: Props) {
    return <AllList key={props.publications.map((p) => p.publisherId).sort().join()} {...props} />;
}

function AllList({ publications, ...rest }: Props) {
    const [useAllArticles] = useState(() => {
        const fetchPage = keptAllPublicationsPages(
            publications.map((p) => p.publisherId),
            (id, after, first) => ArticleService.getArticlesForPublisher(id, { after, first, order: 'NEWEST' }),
        );
        // Only this list's first request may be answered from memory; every later first page is a refresh.
        let back = true;
        return makeUsePublicationArticles({
            ...defaultPublicationArticlesPorts,
            fetchPage: (_id, _order, after, first) => {
                const page = fetchPage(after, first, back);
                back = false;
                return page;
            },
        });
    });
    // The pager mounts the neighbours too: nothing is asked until this page is the one on screen.
    const [seen, setSeen] = useState(rest.active);
    if (rest.active && !seen) setSeen(true);
    const sourceNames = publications.flatMap((p) => p.sourceNames ?? [p.rawName]);
    const result = useAllArticles(seen ? 'all' : null, 'NEWEST', { sourceNames });
    return <ArticleList result={result} testID="explore-pub-list-all" {...rest} />;
}
