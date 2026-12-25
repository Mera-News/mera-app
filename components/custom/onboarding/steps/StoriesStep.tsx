// Setup's story step, one page for any number of stories:
//   ASK   the question with its suggestions; once a story is followed, its card sits above "Follow another
//         story" and Continue moves on (never while a typed list is open).
//   NEWS  after a pick the whole question gives way to the card, with today's news for that story under it.
//         Continue (once that news has answered) goes back to ASK.
// Back undoes the last pick of this visit only; "−" stops following at once.
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import FollowedStoryCard from '@/components/custom/tracked-stories/FollowedStoryCard';
import { appearIn } from '@/components/ui/appear/presets';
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
import { useNewsProblem } from '../parts/news-problem';
import PickList from '../parts/PickList';

/** Room for the floating Continue under the question. */
const CONTINUE_CLEARANCE = 86;
const MOMENTS = ['onboarding.v2.moments.firstFollow', 'onboarding.v2.moments.secondFollow'] as const;

/** The last pick of this visit, the one Back can still undo. `words` is what the blank held before it. */
type Pick = { id: string; created: boolean; words: string };

export default function StoriesStep({ counts, news, onDone, hotTopics }: StepProps) {
  // The story records mutate in place: the compiler would cache what it drew the first time.
  'use no memo';
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const motion = useMotionAllowed();
  const problem = useNewsProblem();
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
  const showingNews = onNews && !!last;

  const pick = async (choice: FollowChoice) => {
    if (saving.current) return;
    saving.current = true;
    Keyboard.dismiss();
    try {
      const result = await followOnboardingStory({ label: choice.label, searchText: choice.search });
      if (result === 'skipped') throw new Error('follow skipped');
      const id = await followedStoryId(choice.search);
      if (!id) throw new Error('follow not found');
      setLast({ id, created: result === 'followed', words });
      setWords('');
      setOnNews(true);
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
    open: !showingNews,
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

  // Two closers, not one: Back takes a closer off the stack, so each state registers its own. An open
  // typed list registers after them, so it closes first.
  useCloseOnBack(showingNews, () => {
    if (!last) return;
    if (last.created) void deleteTrackedStoryById(last.id);
    setWords(last.words);
    setLast(null);
    setOnNews(false);
  });
  useCloseOnBack(!!last && !onNews, () => setOnNews(true));
  useCloseOnBack(rows.matching, () => {
    Keyboard.dismiss();
    setWords('');
  });

  // By the story, never `pageGroup`: with no match that answers with another story's news.
  const group = showingNews ? news.groups.find((g) => g.kind === 'follow' && g.storyId === last.id) : undefined;
  const answered =
    problem !== null ||
    (!!group && (group.cards.length > 0 || group.status === 'empty' || group.status === 'error' || group.status === 'offline'));
  const hasCards = !!stories?.length;
  useContinue(
    showingNews
      ? answered ? { enabled: true, onPress: () => setOnNews(false) } : null
      : hasCards && !rows.matching ? { enabled: true, onPress: onDone } : null,
  );

  if (!stories) return null;

  const tight = isTight(height, keyboard);
  const nth = showingNews ? stories.findIndex((s) => s.id === last.id) : -1;
  const moment = last?.created && nth >= 0 ? MOMENTS[nth] : undefined;

  return (
    <View style={styles.root} testID="onboarding-stories">
      {hasCards ? (
        <ScrollView
          style={styles.shrink}
          contentContainerStyle={styles.cards}
          keyboardShouldPersistTaps="handled"
          onScroll={notifyScrollTick}
          scrollEventThrottle={16}
          onContentSizeChange={notifyScrollTick}
        >
          {stories.map((story, i) => (
            <Animated.View key={story.id} layout={motion ? LinearTransition.duration(150) : undefined}>
              <FollowedStoryCard
                story={story}
                folded={tight || (stories.length > 2 && i < stories.length - 1)}
                onRemove={() => unfollow(story.id)}
              />
            </Animated.View>
          ))}
        </ScrollView>
      ) : null}
      {showingNews ? (
        <Animated.View key="news" style={styles.fill} entering={appearIn()}>
          <NewsPage kind="follow" group={group} moment={moment ? t(moment) : undefined} testID="onboarding-news-follow" />
        </Animated.View>
      ) : (
        <ScrollView
          style={styles.ask}
          contentContainerStyle={[styles.askContent, hasCards && { paddingBottom: CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom) }]}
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
            testID="onboarding-follow-field"
          />
          {!words.trim() ? <PickList rows={rows.hotRows} loading={!!hotTopics?.loading} testID="onboarding-follow-hot" /> : null}
          {rows.showMatches ? (
            <PickList
              line={rows.rows.length > 1 ? t('onboarding.v2.follow.pickOne') : undefined}
              rows={rows.rows}
              loading={rows.loading}
              testID="onboarding-follow-pick"
            />
          ) : null}
        </ScrollView>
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
});
