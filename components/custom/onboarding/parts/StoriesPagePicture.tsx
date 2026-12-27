// The Stories tab's page as a picture, inside setup: nothing on it can be tapped or read out, and
// `active={false}` keeps it from marking stories as opened.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import PageStrip, { HEADER_SIDE_PAD, HEADER_TOP_PAD, SearchButton } from '@/components/custom/nav/PageStrip';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import { useColors } from '@/lib/theme/tokens';

const noop = () => {};

export default function StoriesPagePicture() {
    const { t } = useTranslation();
    const c = useColors();
    const insets = useSafeAreaInsets();
    const title = t('nav.page.stories');
    return (
        <View
            style={[styles.page, { backgroundColor: c.base, paddingTop: insets.top }]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID="setup-stories-picture"
        >
            <View style={styles.header}>
                <PageStrip variant="title" tabLabel={title} title={title} pages={[]} activeId="stories" onSelect={noop} trailing={<SearchButton onPress={noop} />} />
            </View>
            <TrackedStoriesScreen active={false} inSetup />
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1 },
    header: { paddingHorizontal: HEADER_SIDE_PAD, paddingTop: HEADER_TOP_PAD },
});
