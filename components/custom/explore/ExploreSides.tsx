// The top row of Explore: For you's switch (the segmented `PageStrip`) between its two sides, and search.
import React from 'react';
import { useTranslation } from 'react-i18next';

import type { PageId } from '@/components/custom/nav/page-registry';
import PageStrip, { SearchButton } from '@/components/custom/nav/PageStrip';
import type { ExploreSide } from '@/lib/navigation/page-order';

const SIDES = [
    { id: 'places', icon: 'place' },
    { id: 'publications', icon: 'newspaper' },
] as const;

// The strip is typed by page id; here its two ids are the sides.
const asPageId = (side: ExploreSide) => side as string as PageId;

export default function ExploreSides({
    side,
    onSelect,
    onSearch,
}: {
    readonly side: ExploreSide;
    readonly onSelect: (side: ExploreSide) => void;
    readonly onSearch: () => void;
}) {
    const { t } = useTranslation();
    return (
        <PageStrip
            variant="segmented"
            tabLabel={t('tabs.exploreTitle')}
            pages={SIDES.map(({ id, icon }) => ({ id: asPageId(id), label: t(`explore.sides.${id}`), icon }))}
            activeId={asPageId(side)}
            onSelect={(id) => onSelect(id as string as ExploreSide)}
            trailing={<SearchButton onPress={onSearch} />}
        />
    );
}
