// What steers the Feed, at the end of the Profile page. Titles only (owner). Its own component: it
// alone reads the two switches, so a tap redraws these rows and not the fact list above.
import { setFeedAlgo, setFeedMinimap, useFeedAlgo, useFeedMinimap } from '@/components/custom/feed/feed-view-prefs';
import { Switch } from '@/components/ui/switch';
import { router, type Href } from 'expo-router';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Group, Row } from './rows';

const open = (screen: 'sources' | 'activity') => router.push(`/logged-in/app_container/feed/${screen}` as Href);

const ConfigRows: React.FC = () => {
    const { t } = useTranslation();
    const algo = useFeedAlgo();
    const minimap = useFeedMinimap();

    const toggle = (title: string, value: boolean, onToggle: (on: boolean) => void, testID: string) => (
        <Row
            title={title}
            trailing={<Switch testID={testID} value={value} onToggle={onToggle} size="md" accessibilityLabel={title} />}
        />
    );

    return (
        <View style={{ gap: 10, marginTop: 12 }}>
            <Group card>
                <Row testID="config-publications" title={t('you.profile.sources')} onPress={() => open('sources')} />
                <Row testID="config-changes" title={t('you.profile.changes')} onPress={() => open('activity')} />
            </Group>
            <Group card>
                {toggle(t('feedAlgorithm.autoTitle'), algo.autoInsert, (on) => setFeedAlgo({ autoInsert: on }), 'config-auto-insert')}
                {toggle(t('display.minimapTitle'), minimap, setFeedMinimap, 'feed-minimap-switch')}
            </Group>
        </View>
    );
};

export default ConfigRows;
