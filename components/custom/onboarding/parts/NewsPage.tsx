// One onboarding news page for a follow or a fact: ONE answer's group under its heading, in the only
// scroller on the page. A follow draws compact cards (NewsCard); a fact page is the fact screen the Feed
// opens (FactFeedScreen) as a preview, exactly what that screen shows. Cards open nothing during
// onboarding: a tap says the article can be read in the app. World and country news is Explore's lists (SetupExplore).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import FactFeedScreen from '@/components/custom/for-you/FactFeedScreen';
import { useProcessingSnapshot } from '@/components/custom/processing/use-processing-snapshot';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useMotionAllowed } from '@/lib/motion-gate';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useIsConnected } from '@/lib/stores/network-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { notifyScrollTick } from '@/lib/visibility-tick';
import Animated, { LinearTransition } from 'react-native-reanimated';

import type { OnboardingNewsGroup } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from './BlankSentence';
import { cardKey, CompactNewsCard } from './NewsCard';
import { useNewsProblem } from './news-problem';
import NewsRun from './NewsRun';

interface NewsPageProps {
  kind: 'follow' | 'fact';
  group: OnboardingNewsGroup | undefined;
  /** The followed story's name, the page's header, in the reader's language. */
  title?: string;
  /** A fact page: whether the preview shows cards or its settled empty line (not the loader). */
  onShownChange?: (shown: boolean) => void;
  /** Inside a sheet's own scroller (the Follow a story sheet): no scroller or Continue clearance of its own. */
  embedded?: boolean;
  testID: string;
}

/** Cards take their place in the list as priorities land: a quiet 220 ms layout
 *  transition, off in Lite and under Reduce Motion (nothing moves there). */
const CARD_TRANSITION = LinearTransition.duration(150);

export default function NewsPage({ kind, group, title, onShownChange, embedded, testID }: NewsPageProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const insets = useSafeAreaInsets();
  const motionAllowed = useMotionAllowed();

  const subject = group?.subject ?? '';
  const factId = kind === 'fact' ? group?.factId : undefined;
  // How many stories the fact screen shows: none yet keeps the loader in the list's place.
  const [factCount, setFactCount] = useState(0);
  const readLater = useMemo(() => () => toastManager.showInfo(t('onboarding.v2.news.readLater')), [t]);
  const status = group?.status ?? 'loading';
  const cards = group?.cards ?? [];
  const inline = kind === 'follow';
  const waiting = status === 'loading' && cards.length === 0;
  const watching = status === 'empty';
  // Whether the feed pipeline is still working, for the fact page's settled-empty line.
  const processing = useProcessingSnapshot();
  const stageLabel = t('onboarding.v2.news.fetching');
  const problemKey = useNewsProblem();
  // The scheduler may skip a reconnect right after a sync, so a follow still waiting asks again itself.
  const connected = useIsConnected();
  const wasConnected = useRef(connected);
  useEffect(() => {
    if (inline && cards.length === 0 && connected && !wasConnected.current)
      void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true });
    wasConnected.current = connected;
  }, [connected, inline, cards.length]);

  const loader = (
    // A fact's news comes from the feed's own reading: the moving tray alone says it is on its way, no stage
    // count (owner). A follow runs blank headlines instead (NewsRun).
    <View
      style={[styles.center, factId ? styles.inList : null, embedded && styles.centerEmbedded]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={stageLabel}
      testID="onboarding-news-loading"
    >
      <StateGlyph kind="tray" size={56} color={colors.ink2} moving />
    </View>
  );
  // Came back with nothing: under the pick, one line saying Mera keeps at it (owner).
  const watchingLine = (
    <View style={[styles.center, factId ? styles.inList : null, embedded && styles.centerEmbedded]}>
      <Text style={[styles.watching, { color: colors.ink2 }]} testID="onboarding-news-watching">
        {t(
          kind === 'follow'
            ? 'onboarding.v2.news.watchingStory'
            : 'onboarding.v2.news.watchingNews',
        )}
      </Text>
    </View>
  );
  const more = (
    <Text style={[styles.more, { color: colors.ink3 }]} testID="onboarding-news-more">
      {t(kind === 'follow' && !embedded ? 'onboarding.v2.news.moreAfter' : 'onboarding.v2.news.moreInFeed')}
    </Text>
  );
  // Rows on the phone but none Mera kept, and nothing reading: nothing more is coming for now.
  const settledEmpty = watching || (status === 'ready' && !processing.visible);
  const factShown = factId != null && (factCount > 0 || settledEmpty);
  useEffect(() => {
    onShownChange?.(factShown);
  }, [factShown, onShownChange]);

  return (
    <View style={embedded ? styles.grow : styles.root} testID={testID}>
      <View style={[styles.header, embedded && styles.sidesEmbedded]}>
        {inline ? (
          title ? (
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={SHEET_MAX_SCALE}
              // A long typed story must leave the news on screen; a screen reader still reads all of it.
              numberOfLines={3}
              style={[styles.title, { color: colors.ink }, dir.text]}
            >
              {title}
            </Text>
          ) : embedded && !watching ? (
            // A sheet: a small heading, none over the empty line (a heading over nothing).
            <Text accessibilityRole="header" style={[styles.compactHeading, { color: colors.ink }, dir.text]}>
              {t('onboarding.v2.news.heading')}
            </Text>
          ) : null
        ) : subject ? (
          // The reader's pick, right under the success line in every state, so they see it was recorded
          // (owner). A row, not a Text: the translated subject can draw a shimmer View while it translates.
          <View
            accessible
            accessibilityRole="header"
            style={[styles.headingRow, { flexDirection: dir.row }]}
          >
            <TranslatableDynamic
              text={subject}
              textLanguage="en"
              style={{ ...styles.heading, color: colors.ink, ...dir.text }}
              failedGlyph="decorative"
            />
          </View>
        ) : null}
      </View>
      {factId ? (
        <FactFeedScreen
          factId={factId}
          statement={subject}
          onPreviewPress={readLater}
          previewEmpty={settledEmpty ? watchingLine : loader}
          previewFooter={factCount > 0 ? more : null}
          onPreviewCount={setFactCount}
          bottomClearance={insets.bottom + 110}
        />
      ) : inline ? (
        <NewsRun
          embedded={embedded}
          problem={problemKey ? t(problemKey) : null}
          nothing={watching && !problemKey ? watchingLine : null}
        >
          {cards.length === 0 ? null : embedded ? (
            <View testID="onboarding-news-scroll" style={[styles.list, styles.sidesEmbedded]}>
              {cards.map((card) => (card.kind === 'row' ? <CompactNewsCard key={cardKey(card)} card={card} tappable={false} /> : null))}
              {status !== 'loading' ? more : null}
            </View>
          ) : (
            <ScrollView
              testID="onboarding-news-scroll"
              style={styles.flex}
              contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }]}
              onScroll={notifyScrollTick}
              scrollEventThrottle={16}
              onContentSizeChange={notifyScrollTick}
            >
              {/* No gap of our own between cards: the Feed's rows sit on their hairlines. */}
              {cards.map((card) => (
                <Animated.View key={cardKey(card)} layout={motionAllowed ? CARD_TRANSITION : undefined}>
                  {card.kind === 'row' ? <CompactNewsCard card={card} /> : null}
                </Animated.View>
              ))}
              {status !== 'loading' ? more : null}
            </ScrollView>
          )}
        </NewsRun>
      ) : waiting ? (
        loader
      ) : watchingLine}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // As tall as the sheet's body, or as its cards when they are longer.
  grow: { flexGrow: 1 },
  // Fills the space the list would take, so the mark or line sits in the middle of it.
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 110,
  },
  watching: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  flex: { flex: 1 },
  header: { paddingTop: 16, paddingHorizontal: 20, gap: 6 },
  // The question's size (BlankSentence).
  title: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
  // The Heading size of the type scale.
  heading: { fontSize: 26, lineHeight: 37, fontWeight: '700' },
  compactHeading: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  // A space's width between the words around a block subject.
  headingRow: { flexWrap: 'wrap', alignItems: 'baseline', columnGap: 7 },
  // Inside the fact screen's list, which already ends clear of Continue.
  inList: { paddingBottom: 0 },
  more: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingTop: 20 },
  // The gap under the heading is NewsRun's, shared with the wait.
  list: { paddingHorizontal: 20, gap: 2 },
  // The sheet's body already has its sides.
  sidesEmbedded: { paddingHorizontal: 0 },
  centerEmbedded: { flex: 0, paddingVertical: 32, paddingBottom: 32 },
});
