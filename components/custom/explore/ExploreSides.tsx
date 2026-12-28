// The top row of Explore: news search, For you's switch (the segmented `PageStrip`) between its two sides, and the
// button that adds a tab to the open one.
import { router } from 'expo-router';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { PageId } from '@/components/custom/nav/page-registry';
import { RingButton } from '@/components/custom/nav/HelpButton';
import PageStrip, { SearchButton } from '@/components/custom/nav/PageStrip';
import SetupSpot from '@/components/custom/setup/SetupSpot';
import type { ExploreSide } from '@/lib/navigation/page-order';
import type { SetupLevel } from '@/lib/setup/setup-store';

const SIDES = [
    { id: 'places', icon: 'place', gap: 'round', add: 'explore.addPlace' },
    { id: 'publications', icon: 'newspaper', gap: 'square', add: 'explore.addPublication' },
] as const;

// The strip is typed by page id; here its two ids are the sides.
const asPageId = (side: ExploreSide) => side as string as PageId;

export default function ExploreSides({
    side,
    onSelect,
    onAdd,
    dead = false,
    addLevel = false,
}: {
    readonly side: ExploreSide;
    readonly onSelect: (side: ExploreSide) => void;
    readonly onAdd: () => void;
    /** Setup: each side has its own question, so the switch and search are drawn only. The add button stays. */
    readonly dead?: boolean;
    /** Setup's own questions here: how strongly the add button is lit. */
    readonly addLevel?: SetupLevel | false;
}) {
    const { t } = useTranslation();
    const open = SIDES.find((s) => s.id === side)!;
    return (
        <PageStrip
            variant="segmented"
            tabLabel={t('tabs.exploreTitle')}
            pages={SIDES.map(({ id, icon }) => ({ id: asPageId(id), label: t(`explore.sides.${id}`), icon }))}
            activeId={asPageId(side)}
            onSelect={(id) => onSelect(id as string as ExploreSide)}
            dead={dead}
            leading={
                <View
                    pointerEvents={dead ? 'none' : 'auto'}
                    accessibilityElementsHidden={dead}
                    importantForAccessibility={dead ? 'no-hide-descendants' : 'auto'}
                >
                    {/* A root push, so Explore stays mounted underneath and Cancel lands where it was. */}
                    <SearchButton onPress={() => router.push('/logged-in/search')} />
                </View>
            }
            trailing={
                <SetupSpot name="addTab" level={addLevel}>
                    <RingButton icon={open.icon} plus={open.gap} label={t(open.add)} onPress={onAdd} testID="explore-add" />
                </SetupSpot>
            }
        />
    );
}
