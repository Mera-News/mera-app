// For you > Config: what steers the Feed, in one place. Titles only (owner).
import { setFeedAlgo, setFeedMinimap, useFeedAlgo, useFeedMinimap } from '@/components/custom/feed/feed-view-prefs';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';
import { Switch } from '@/components/ui/switch';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { router, type Href } from 'expo-router';
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';
import { Group, Row } from './rows';

const open = (screen: 'sources' | 'activity') => router.push(`/logged-in/app_container/feed/${screen}` as Href);

const ConfigPage: React.FC<{ readonly header: PageHeaderBinding }> = ({ header }) => {
    const { t } = useTranslation();
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.ScrollView>(null);
    const tracked = useTrackedScroll(header.scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    const endClearance = useListEndClearance();
    const algo = useFeedAlgo();
    const minimap = useFeedMinimap();

    const toggle = (title: string, value: boolean, onToggle: (on: boolean) => void, testID: string) => (
        <Row
            title={title}
            trailing={<Switch testID={testID} value={value} onToggle={onToggle} size="md" accessibilityLabel={title} />}
        />
    );

    return (
        <Animated.ScrollView
            ref={listRef}
            testID="config-page"
            onScroll={tracked.onScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: header.headerHeight + PAGE_CONTENT_GAP, paddingHorizontal: PAGE_SIDE_INSET, paddingBottom: endClearance, gap: 10 }}
        >
            <Group card>
                <Row testID="config-publications" title={t('you.profile.sources')} onPress={() => open('sources')} />
                <Row testID="config-changes" title={t('you.profile.changes')} onPress={() => open('activity')} />
            </Group>
            <Group card>
                {toggle(t('feedAlgorithm.autoTitle'), algo.autoInsert, (on) => setFeedAlgo({ autoInsert: on }), 'config-auto-insert')}
                {toggle(t('display.minimapTitle'), minimap, setFeedMinimap, 'feed-minimap-switch')}
            </Group>
        </Animated.ScrollView>
    );
};

export default ConfigPage;
