// The Latest / Headlines choice at the top of an Explore country or publication list. Session state
// only: WorldPages holds it per page and keys each list by it.
import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export type ExploreSort = 'latest' | 'headlines';

const OPTIONS: readonly ExploreSort[] = ['latest', 'headlines'];

export default function PageSortChip({ value, onChange }: { readonly value: ExploreSort; readonly onChange: (next: ExploreSort) => void }) {
    const { t } = useTranslation();
    const labelOf = useCallback((o: ExploreSort) => (o === 'latest' ? t('publicationPage.latest') : t('sources.topHeadlines')), [t]);
    return (
        <View style={{ alignItems: 'flex-start' }}>
            <InlineChoiceChip options={OPTIONS} value={value} labelOf={labelOf} a11yLabelOf={labelOf} onChange={onChange} menuAlign="leading" rowRole="radio" testID="explore-sort" />
        </View>
    );
}
