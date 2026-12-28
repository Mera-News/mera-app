// The Stories tab: one page (`stories`) under the heading "Stories", no
// track, with "+ Follow a story" (the Follow a story sheet) at the heading's end.
// The followed stories are TrackedStoriesScreen.

import TapPressable from '@/components/custom/cards/TapPressable';
import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import { useReportSetupBand } from '@/components/custom/setup/use-setup-band';
import { openFollowSheet } from '@/components/custom/sheets/sheet-store';
import { Text } from '@/components/ui/text';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { useSetupStep } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import TrackedStoriesScreen from './TrackedStoriesScreen';

export function StoriesPages() {
  const { t } = useTranslation();
  const title = t('nav.page.stories');
  const pills: PagePill[] = useMemo(() => [{ id: 'stories', label: title }], [title]);
  const renderPage = useCallback(
    ({ active, header }: PageRenderProps) => (
      <TrackedStoriesScreen active={active} scrollHandler={header.scrollHandler} headerHeight={header.headerHeight} />
    ),
    [],
  );
  return (
    <TabPages
      tab="stories"
      pages={pills}
      title={title}
      trailing={<FollowStoryButton />}
      renderPage={renderPage}
      testID="stories-pages"
    />
  );
}

/** The header's "+ Follow a story". While setup's follow question has no story it is the one bright thing:
 *  judged from the read count, never a list that starts empty. */
function FollowStoryButton() {
  const { t } = useTranslation();
  const c = useColors();
  const focused = useIsFocused();
  const step = useSetupStep();
  const counts = useOnboardingCounts();
  const band = useReportSetupBand(focused && step === 'follow' && counts?.follows === 0);
  const label = t('meraHints.stories.follow');
  return (
    <View {...band} collapsable={false} style={styles.follow}>
      <TapPressable
        onPress={openFollowSheet}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID="stories-follow-story"
        style={styles.tap}
      >
        <View style={[styles.pill, { borderColor: c.line, backgroundColor: c.surfaceRaised }]}>
          <MaterialIcons name="add" size={18} color={c.ink} allowFontScaling={false} />
          {/* locked (1.2x): the big heading keeps its word, so this is what gives way; it shrinks, then cuts. */}
          <Text
            scaleTier="locked"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[styles.label, { color: c.ink }]}
          >
            {label}
          </Text>
        </View>
      </TapPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  follow: { maxWidth: '100%' },
  tap: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  label: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
});

export default StoriesPages;
