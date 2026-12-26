// Profile as a picture, inside setup: nothing on it can be tapped or read out. Not ProfileHub itself,
// which scrolls, fetches the persona and opens sheets.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import FactCard from '@/components/custom/facts/FactCard';
import { useFactCards } from '@/components/custom/facts/use-fact-cards';
import AddRow from '@/components/custom/for-you/AddRow';
import { FEED_PAGE_ICONS, PAGE_CONTENT_GAP, PAGE_META, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import PageStrip, { HEADER_SIDE_PAD, HEADER_TOP_PAD } from '@/components/custom/nav/PageStrip';
import { useHubFacts } from '@/components/custom/you/use-hub-data';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { useOnboardingDirection } from '../flow/direction';

const noop = () => {};
const PAGES = ['feed', 'profile'] as const;

export default function ProfilePagePicture() {
    const { t } = useTranslation();
    const c = useColors();
    const insets = useSafeAreaInsets();
    const dir = useOnboardingDirection();
    const facts = useHubFacts();
    const cardOf = useFactCards('setup-profile', true);
    const pages = PAGES.map((id) => ({ id, label: t(PAGE_META[id].labelKey) as string, icon: FEED_PAGE_ICONS[id] }));
    return (
        <View
            style={[styles.page, { backgroundColor: c.base, paddingTop: insets.top }]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID="setup-profile-picture"
        >
            <View style={styles.header}>
                <PageStrip
                    variant="segmented"
                    tabLabel={t('feed.forYouTitle')}
                    // The layout is not mirrored until the restart, so the order is.
                    pages={dir.flip ? [...pages].reverse() : pages}
                    activeId="profile"
                    onSelect={noop}
                    mirrored={dir.flip}
                />
            </View>
            {/* Cards that land need a tick, or their words are never translated. */}
            <View style={styles.list} onLayout={notifyScrollTick}>
                <View style={styles.add}>
                    <AddRow label={t('facts.addFact')} onPress={noop} testID="setup-profile-add" direction={dir.row} />
                </View>
                {(facts ?? []).map((fact) => (
                    <FactCard key={fact.id} {...cardOf(fact).props} announce={false} onRemove={noop} />
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, overflow: 'hidden' },
    header: { paddingHorizontal: HEADER_SIDE_PAD, paddingTop: HEADER_TOP_PAD },
    list: { paddingTop: PAGE_CONTENT_GAP, paddingHorizontal: PAGE_SIDE_INSET },
    add: { marginBottom: 12 },
});
