import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { PAGE_CONTENT_GAP } from '@/components/custom/nav/page-registry';
import TabPages from '@/components/custom/nav/TabPages';
import type { PageHeaderBinding, PagePill, PageRenderProps } from '@/components/custom/nav/types';
import { DEFAULT_PAGE_ORDER } from '@/lib/navigation/page-order';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import React, { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';

/** Settings: app settings only, plan card first. Ends above the tab bar
 *  and the Mera button. */
const SettingsPage: React.FC<{ readonly header: PageHeaderBinding }> = ({ header }) => {
    const endClearance = useListEndClearance();
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.ScrollView>(null);
    const tracked = useTrackedScroll(header.scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    return (
        <Animated.ScrollView
            ref={listRef}
            testID="settings-page"
            onScroll={tracked.onScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: header.headerHeight + PAGE_CONTENT_GAP, paddingBottom: endClearance }}
        >
            <AppPreferencesTab />
        </Animated.ScrollView>
    );
};


/**
 * The Settings tab (its folder and TabId stay `you`): one page, today's
 * Settings, under the heading "Settings". Profile moved to For you.
 */
export function YouPages() {
    const { t } = useTranslation();
    const title = t('tabs.settings');
    const pills: PagePill[] = useMemo(() => DEFAULT_PAGE_ORDER.you.map((id) => ({ id, label: title })), [title]);
    const renderPage = useCallback(({ header }: PageRenderProps) => <SettingsPage header={header} />, []);
    return <TabPages tab="you" pages={pills} title={title} renderPage={renderPage} testID="you-pages" />;
}
