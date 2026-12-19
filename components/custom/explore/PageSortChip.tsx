// The Latest / Top headlines choice, drawn as the Explore page title (owner: the sort lives in the title
// and applies to every Explore page at once). Process state only: WorldPages holds it, so a relaunch
// opens on Top headlines again.
import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

export type ExploreSort = 'latest' | 'headlines';

const OPTIONS: readonly ExploreSort[] = ['headlines', 'latest'];

export default function PageSortChip({ value, onChange }: { readonly value: ExploreSort; readonly onChange: (next: ExploreSort) => void }) {
    const { t } = useTranslation();
    const labelOf = useCallback((o: ExploreSort) => (o === 'latest' ? t('publicationPage.latest') : t('sources.topHeadlines')), [t]);
    return <InlineChoiceChip options={OPTIONS} value={value} labelOf={labelOf} a11yLabelOf={labelOf} onChange={onChange} menuAlign="leading" rowRole="radio" look="title" testID="explore-sort" />;
}
