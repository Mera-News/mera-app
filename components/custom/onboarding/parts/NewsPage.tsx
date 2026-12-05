// One onboarding news page for a follow or a fact: ONE answer's group under its heading, in the only
// scroller on the page. A follow draws compact cards; a fact page draws every card full with Mera's note.
// Cards open nothing during onboarding (NewsCard). World and country show the World list (ScopePreview).
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import MeraLogo from '@/components/custom/MeraLogo';
import { useProcessingSnapshot } from '@/components/custom/processing/use-processing-snapshot';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import type { ProcessingStageId } from '@/lib/services/processing-stage';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import Animated, { LinearTransition } from 'react-native-reanimated';

import type { OnboardingNewsGroup } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import { cardKey, CompactNewsCard, FullNewsCard } from './NewsCard';

interface NewsPageProps {
  kind: 'follow' | 'fact';
  group: OnboardingNewsGroup | undefined;
  /** A success line at the top of the page. */
  moment?: string;
  testID: string;
}

/** The feed's six pipeline stages collapsed into the three the onboarding loader shows. */
type StageStep = { key: 'onboarding.v2.news.fetching' | 'onboarding.v2.news.scoring' | 'onboarding.v2.news.reasons'; n: 1 | 2 | 3 };
const STAGE_STEP: Partial<Record<ProcessingStageId, StageStep>> = {
    fetching: { key: 'onboarding.v2.news.fetching', n: 1 },
    downloading: { key: 'onboarding.v2.news.fetching', n: 1 },
    grouping: { key: 'onboarding.v2.news.fetching', n: 1 },
    analysing: { key: 'onboarding.v2.news.scoring', n: 2 },
    summarising: { key: 'onboarding.v2.news.reasons', n: 3 },
};

/** Cards take their place in the list as priorities land: a quiet 220 ms layout
 *  transition, off in Lite and under Reduce Motion (nothing moves there). */
const CARD_TRANSITION = LinearTransition.duration(150);

export default function NewsPage({ kind, group, moment, testID }: NewsPageProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const insets = useSafeAreaInsets();
  const motionAllowed = useMotionAllowed();

  const faint = [styles.faint, { color: colors.ink3 }, dir.text];

  const subject = group?.subject ?? '';
  const timedOut = !!group?.cards.some((c) => c.kind === 'fact' && c.why === 'timedOut');
  const status = group?.status ?? 'loading';
  const cards = group?.cards ?? [];
  const inline = kind === 'follow';
  const waiting = status === 'loading' && cards.length === 0;
  // Came back with nothing: under the pick, one line saying Mera keeps at it (owner).
  const watching = status === 'empty';
  // The three loading stages, from the same pipeline the Feed's processing card reads.
  const processing = useProcessingSnapshot();
  const stageStep = (processing.stage && STAGE_STEP[processing.stage]) ?? { key: 'onboarding.v2.news.fetching', n: 1 as const };
  // The three stages are a fact's (find, read, write); a followed story is only fetched, so it shows no count.
  const stageLabel = kind === 'follow' ? t('onboarding.v2.news.fetching') : `${t(stageStep.key)} (${stageStep.n}/3)`;

  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.header}>
        {moment ? (
          <Text style={[styles.moment, { color: colors.ink }, dir.text]}>{moment}</Text>
        ) : null}
        {inline ? (
          // The question already shows what the reader picked, so the news area
          // only needs a small heading (owner).
          <Text accessibilityRole="header" style={[styles.compactHeading, { color: colors.ink }, dir.text]}>
            {t('onboarding.v2.news.heading')}
          </Text>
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
      {waiting ? (
        // A story or fact page's news comes from the feed's own reading: the moving mark says it is on its way.
        <View
          style={styles.center}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={stageLabel}
          testID="onboarding-news-loading"
        >
          <MeraLogo size={96} animated scrollCards />
          <Text style={[styles.stage, { color: colors.ink2 }, dir.text]}>
            {stageLabel}
          </Text>
        </View>
      ) : watching ? (
        <View style={styles.center}>
          <Text style={[styles.watching, { color: colors.ink2 }]} testID="onboarding-news-watching">
            {t(
              kind === 'follow'
                ? 'onboarding.v2.news.watchingStory'
                : 'onboarding.v2.news.watchingNews',
            )}
          </Text>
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
              {card.kind === 'fact' ? (
                <FullNewsCard card={card} />
              ) : card.kind === 'row' ? (
                <CompactNewsCard card={card} />
              ) : null}
            </Animated.View>
          ))}
          {timedOut ? <Text style={faint}>{t('onboarding.v2.news.stillReading')}</Text> : null}
          {cards.length > 0 && status !== 'loading' ? (
            <Text style={[styles.more, { color: colors.ink3 }]} testID="onboarding-news-more">
              {t('onboarding.v2.news.moreInFeed')}
            </Text>
          ) : null}
        </ScrollView>
      )}
      {/* The three loading steps as a floating pill while the pipeline still works on
          this page's news (with cards already on screen the centred mark never shows).
          Facts only (owner): a followed story's cards are its whole answer, and the pipeline
          keeps running after them, so the pill outstayed them there. */}
      {kind === 'fact' && processing.visible && !waiting ? (
        <View
          pointerEvents="none"
          style={[
            styles.pill,
            { bottom: insets.bottom + 76, backgroundColor: colors.surface, borderColor: colors.line },
          ]}
          testID="onboarding-news-processing"
        >
          <Text style={[styles.pillText, { color: colors.ink }]} accessibilityRole="text">
            {stageLabel}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Fills the space the list would take, so the mark or line sits in the middle of it.
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 110,
  },
  watching: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  stage: { fontSize: 15, lineHeight: 22, marginTop: 12, fontWeight: '600' },
  flex: { flex: 1 },
  header: { paddingTop: 16, paddingHorizontal: 24, gap: 6 },
  moment: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  // The Heading size of the type scale.
  heading: { fontSize: 26, lineHeight: 37, fontWeight: '700' },
  compactHeading: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  // A space's width between the words around a block subject.
  headingRow: { flexWrap: 'wrap', alignItems: 'baseline', columnGap: 7 },
  faint: { fontSize: 14, lineHeight: 20 },
  more: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingTop: 20 },
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    minHeight: 36,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  list: { paddingTop: 4, paddingHorizontal: 24, gap: 2 },
});
