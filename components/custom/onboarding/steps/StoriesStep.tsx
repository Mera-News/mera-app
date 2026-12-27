// Setup's story step. Setup takes two stories at most (following is unlimited everywhere else):
//   ASK   the question with its suggestions; once a story is followed, its card sits above "Follow another
//         story" and Continue moves on (never while a typed list is open). With two, the cards and Continue only.
//   NEWS  after the first pick the question gives way to the story's name, with today's news for it under it.
//         Continue, there from the start, goes back to ASK. With a card already there, a pick goes straight
//         to its card: the card fills in as the story's news arrives, and nothing waits for it.
// Back undoes the last pick of this visit only; "−" stops following at once.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Keyboard, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import FollowedStoryCard from '@/components/custom/tracked-stories/FollowedStoryCard';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { observeActive } from '@/lib/database/services/tracked-story-service';
import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import logger from '@/lib/logger';
import { useMotionAllowed } from '@/lib/motion-gate';
import { toastManager } from '@/lib/toast-manager';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { deleteTrackedStoryById, followOnboardingStory, followedStoryId, useStoredFollows } from '../flow/deps';
import type { StepProps } from '../flow/step-props';
import { isTight } from '../flow/tight';
import { useFollowRows, type FollowChoice } from '../flow/use-follow-rows';
import { useKeyboardHeight } from '../flow/use-keyboard-up';
import BlankSentence from '../parts/BlankSentence';
import NewsPage from '../parts/NewsPage';
import PickList from '../parts/PickList';

/** Room for the floating Continue under the question. */
const CONTINUE_CLEARANCE = 86;
/** Setup offers no more than this; stories already followed beyond it all stay. */
const MAX_STORIES = 2;
/** Continue appears under the finger that picked: a double tap must not press it. */
const DOUBLE_TAP_MS = 350;

/** The last pick of this visit, the one Back can still undo. `words` is what the blank held before it,
 *  `news` whether it opened its news page. */
type Pick = { id: string; created: boolean; words: string; label: string; news: boolean };

export default function StoriesStep({ counts, news, onDone, hotTopics }: StepProps) {
  // The story records mutate in place: the compiler would cache what it drew the first time.
  'use no memo';
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const motion = useMotionAllowed();
  const stored = useStoredFollows();

  // Oldest first; null until the first read, so a relaunch never flashes the first question.
  const [stories, setStories] = useState<TrackedStoryModel[] | null>(null);
  useEffect(() => {
    const sub = observeActive(['member_snapshots_json']).subscribe((rows) =>
      setStories([...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())),
    );
    return () => sub.unsubscribe();
  }, []);

  const [words, setWords] = useState('');
  const [last, setLast] = useState<Pick | null>(null);
  const [onNews, setOnNews] = useState(false);
  const saving = useRef(false);
  const tappedAt = useRef(0);
  const unlessDoubleTap = (go: () => void) => () => {
    if (!saving.current && Date.now() - tappedAt.current >= DOUBLE_TAP_MS) go();
  };
  const showingNews = onNews && !!last;
  const full = (stories?.length ?? 0) >= MAX_STORIES;

  // The card a pick went straight to: it takes the screen reader's place once it is drawn.
  const landed = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (!last || last.news) return;
    AccessibilityInfo.announceForAccessibility(t('sheets.following', { story: last.label }));
    const tag = findNodeHandle(landed.current);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }, [last, t]);

  const pick = async (choice: FollowChoice) => {
    if (saving.current || full) return;
    // Read before the save: the new story lands in the list while it is still going.
    const news = !stories?.length;
    saving.current = true;
    Keyboard.dismiss();
    try {
      const result = await followOnboardingStory({ label: choice.label, searchText: choice.search });
      if (result === 'skipped') throw new Error('follow skipped');
      const id = await followedStoryId(choice.search);
      if (!id) throw new Error('follow not found');
      setLast({ id, created: result === 'followed', words, label: choice.label, news });
      setWords('');
      setOnNews(news);
      tappedAt.current = Date.now();
    } catch (error) {
      logger.warn('[onboarding] follow not saved', { error: String(error) });
      toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
    } finally {
      saving.current = false;
    }
  };

  const rows = useFollowRows({
    country: counts.country,
    value: words,
    open: !showingNews && !full,
    stored,
    hotTopics,
    onPick: (choice) => void pick(choice),
  });

  const unfollow = (id: string) => {
    if (last?.id === id) {
      setLast(null);
      setOnNews(false);
    }
    void deleteTrackedStoryById(id);
  };

  const undo = () => {
    if (!last) return;
    if (last.created) void deleteTrackedStoryById(last.id);
    setWords(last.words);
    setLast(null);
    setOnNews(false);
  };
  // Separate closers: Back takes a closer off the stack, so each state registers its own. An open
  // typed list registers after them, so it closes first.
  useCloseOnBack(showingNews, undo);
  useCloseOnBack(!!last?.news && !onNews, () => setOnNews(true));
  useCloseOnBack(!!last && !last.news, undo);
  useCloseOnBack(rows.matching, () => {
    Keyboard.dismiss();
    setWords('');
  });

  // By the story, never `pageGroup`: with no match that answers with another story's news.
  const group = showingNews ? news.groups.find((g) => g.kind === 'follow' && g.storyId === last.id) : undefined;
  const hasCards = !!stories?.length;
  useContinue(
    showingNews
      ? { enabled: true, onPress: unlessDoubleTap(() => setOnNews(false)) }
      : hasCards && !rows.matching ? { enabled: true, onPress: unlessDoubleTap(onDone) } : null,
  );

  if (!stories) return null;

  const tight = isTight(height, keyboard);
  const clearance = { paddingBottom: CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom) };

  return (
    <View style={styles.root} testID="onboarding-stories">
      {hasCards && !showingNews ? (
        <ScrollView
          style={full ? styles.fill : styles.shrink}
          contentContainerStyle={[styles.cards, full && clearance]}
          keyboardShouldPersistTaps="handled"
          onScroll={notifyScrollTick}
          scrollEventThrottle={16}
          onContentSizeChange={notifyScrollTick}
        >
          {stories.map((story, i) => (
            <Animated.View
              key={story.id}
              entering={motion && last?.id === story.id && !last.news ? appearIn() : undefined}
              layout={motion ? LinearTransition.duration(150) : undefined}
            >
              <FollowedStoryCard
                story={story}
                bodyRef={last?.id === story.id ? landed : undefined}
                folded={tight || (stories.length > 2 && i < stories.length - 1)}
                onRemove={() => unfollow(story.id)}
              />
            </Animated.View>
          ))}
        </ScrollView>
      ) : null}
      {showingNews ? (
        <Animated.View key="news" style={styles.fill} entering={appearIn()}>
          <NewsPage kind="follow" group={group} title={last.label} testID="onboarding-news-follow" />
        </Animated.View>
      ) : full ? null : (
        <Animated.View style={styles.ask} exiting={motion ? appearOut() : undefined}>
        <ScrollView
          contentContainerStyle={[styles.askContent, hasCards && styles.below, hasCards && clearance]}
          keyboardShouldPersistTaps="handled"
        >
          <BlankSentence
            template={t(hasCards ? 'onboarding.v2.follow.another' : 'onboarding.v2.follow.sentence')}
            value={words}
            onChangeText={(next) => {
              setWords(next);
              rows.edited();
            }}
            fieldLabel={t('onboarding.v2.follow.field')}
            returnKeyType="done"
            onSubmitEditing={rows.submit}
            ready={rows.ready}
            testID="onboarding-follow-field"
          />
          {!words.trim() ? <PickList rows={rows.hotRows} loading={!!hotTopics?.loading} testID="onboarding-follow-hot" /> : null}
          {rows.matching ? (
            <PickList
              line={t('onboarding.v2.follow.pickOne')}
              lineHidden={rows.rows.length < 2 && !rows.loading}
              rows={rows.rows}
              loading={rows.loading}
              testID="onboarding-follow-pick"
            />
          ) : null}
        </ScrollView>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 8 },
  fill: { flex: 1 },
  shrink: { flexGrow: 0, flexShrink: 1 },
  cards: { paddingHorizontal: 20 },
  // The question and two rows stay in view however many cards sit above.
  ask: { flexGrow: 1, flexShrink: 1, minHeight: 220 },
  askContent: { paddingHorizontal: 20, gap: 18 },
  // The same space over the question under the cards as between its own parts.
  below: { paddingTop: 18 },
});
