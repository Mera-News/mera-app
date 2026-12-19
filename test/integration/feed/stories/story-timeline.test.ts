// useStoryTimelineScreen: a followed story's timeline, driven under renderHook with the real
// stores and the in-memory DB. Stories and topics are seeded through the app's own services
// (tracked-story-service, topic-service). Focus is the hook's `onFocus`, called by the test along
// with its cleanup. Faked: nothing (the screen has no timers).
import { renderHookInScreen } from '@/test/helpers';
import { act, waitFor } from '@testing-library/react-native';
import { useStoryTimelineScreen } from '@/components/custom/tracked-stories/useStoryTimelineScreen';
import {
  applyUpdates,
  getTrackedStoryById,
  stampChecked,
  trackStory,
  type TrackedStoryMemberSnapshot,
} from '@/lib/database/services/tracked-story-service';
import * as trackedStoryService from '@/lib/database/services/tracked-story-service';
import { createTopics, getAllByNormalizedText } from '@/lib/database/services/topic-service';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { saveStandaloneArticle } from '@/lib/database/services/saved-article-suggestion-service';
import database from '@/lib/database';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { setStoryKeepFor } from '@/lib/tracking/track-actions';

const T0 = Date.UTC(2026, 9, 1, 12, 0, 0);
const snap = (articleId: string, hoursAfter: number): TrackedStoryMemberSnapshot => ({
  articleId,
  title: `Headline ${articleId}`,
  pubDateMs: T0 + hoursAfter * 3_600_000,
  languageCode: 'en',
  countryCode: 'NLD',
});

const TOPIC_TEXT = 'harbour bridge repairs';

/**
 * A followed story: its topic, the originating article m1 (seeded as the story's first snapshot),
 * and two members found later (m2, m3) that postdate the seen watermark, so `unseen_count` is 2.
 */
async function seedStory(): Promise<{ storyId: string; topicId: string }> {
  const [topic] = await createTopics([
    { text: TOPIC_TEXT, weight: 0.85, status: 'active', provenance: 'tracked', highPriority: true },
  ]);
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'm1',
    title: 'Headline m1',
    originSurface: 'feed',
    topicId: topic.id,
    topicText: TOPIC_TEXT,
    llmHeadline: 'Harbour bridge repairs',
    initialSnapshot: snap('m1', 0),
  });
  await applyUpdates(story.id, { newMemberIds: ['m3', 'm2'], newSnapshots: [snap('m2', 1), snap('m3', 2)] });
  return { storyId: story.id, topicId: topic.id };
}

const open = async (trackedStoryId: string, onBack = jest.fn(), onDeleted = jest.fn()) => ({
  onBack,
  onDeleted,
  ...(await renderHookInScreen(() =>
    useStoryTimelineScreen({ trackedStoryId, onBack, onDeleted }),
  )),
});

/** Focus the screen the way useFocusEffect does and hand back the effect's cleanup. */
async function focus(hook: { current: { onFocus: () => () => void } }): Promise<() => void> {
  let cleanup!: () => void;
  await act(async () => {
    cleanup = hook.current.onFocus();
  });
  return cleanup;
}

describe('onFocus', () => {
  it('reads the unseen count before markSeen stamps it, then loads the timeline newest first', async () => {
    const { storyId } = await seedStory();
    expect((await getTrackedStoryById(storyId))?.unseenCount).toBe(2);

    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(result.current.newAtOpen).toBe(2));

    expect((await getTrackedStoryById(storyId))?.unseenCount).toBe(0);
    expect(result.current.cards.map((c) => c.articleId)).toEqual(['m3', 'm2', 'm1']);
    expect(result.current.headline).toBe('Harbour bridge repairs');
    expect(result.current.isLlmHeadline).toBe(true);
    expect(result.current.emptyReason).toBe('quiet');
  });

  it('a second open reports nothing new: the first visit cleared the badge', async () => {
    const { storyId } = await seedStory();
    const first = await open(storyId);
    await focus(first.result);
    await waitFor(() => expect(first.result.current.newAtOpen).toBe(2));
    await waitFor(async () => expect((await getTrackedStoryById(storyId))?.unseenCount).toBe(0));

    const second = await open(storyId);
    await focus(second.result);
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(second.result.current.newAtOpen).toBe(0);
    expect(second.result.current.cards).toHaveLength(3);
  });

  it('the cleanup invalidates a load still in flight: a blurred screen writes no state', async () => {
    const { storyId } = await seedStory();
    const { result } = await open(storyId);
    await act(() => {
      result.current.onFocus()(); // focus, then blur before the first read can answer
    });
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(result.current.cards).toEqual([]);
    expect(result.current.isLoading).toBe(true);
  });
});

describe('opened while the follow sync still runs', () => {
  const setSync = (status: 'running' | 'completed') =>
    act(async () => {
      useSchedulerStore.setState((s) => ({ taskCurrentStatus: { ...s.taskCurrentStatus, 'feed-sync': status } }));
    });
  afterEach(() => useSchedulerStore.setState({ taskCurrentStatus: {} }));

  it('keeps loading over an empty story, then shows what the sync found with no refresh', async () => {
    const story = await trackStory({
      stableClusterId: null,
      articleId: '',
      title: 'Harbour bridge',
      originSurface: 'chat',
      topicId: null,
      topicText: TOPIC_TEXT,
    });
    await setSync('running');
    const { result } = await open(story.id);
    await focus(result);
    await waitFor(() => expect(result.current.emptyReason).toBe('quiet'));
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(result.current.cards).toEqual([]);
    expect(result.current.isLoading).toBe(true);

    await applyUpdates(story.id, { newMemberIds: ['m2'], newSnapshots: [snap('m2', 1)] });
    await setSync('completed');
    await waitFor(() => expect(result.current.cards.map((c) => c.articleId)).toEqual(['m2']));
    expect(result.current.isLoading).toBe(false);
  });

  it('a blurred screen does not re-read when the sync ends', async () => {
    const { storyId } = await seedStory();
    await setSync('running');
    const { result } = await open(storyId);
    const blur = await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    await act(async () => blur());
    await applyUpdates(storyId, { newMemberIds: ['m4'], newSnapshots: [snap('m4', 3)] });
    await setSync('completed');
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(result.current.cards).toHaveLength(3);
  });
});

describe('a story missing from the DB', () => {
  it('has the empty reason gone, no cards, and a zero unseen count', async () => {
    const { result } = await open('does-not-exist');
    await focus(result);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.emptyReason).toBe('gone');
    expect(result.current.cards).toEqual([]);
    expect(result.current.newAtOpen).toBe(0);
  });
});

describe('disowning a member ("not part of this story")', () => {
  it('the snapshot leaves the timeline and the row, and the member id STAYS on the row', async () => {
    const { storyId } = await seedStory();
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));

    await act(() => result.current.setConfirmRemove(result.current.entries.find((e) => e.head.articleId === 'm2')!));
    await act(async () => {
      await result.current.handleConfirmRemove();
    });

    expect(result.current.cards.map((c) => c.articleId)).toEqual(['m3', 'm1']);
    expect(result.current.confirmRemove).toBeNull();
    const row = await getTrackedStoryById(storyId);
    expect(row?.memberSnapshots.map((s) => s.articleId)).toEqual(['m3', 'm1']);
    // The reconcile's already-considered ledger keeps it, so the next sync cannot resurrect the card.
    expect(row?.memberArticleIds).toEqual(expect.arrayContaining(['m1', 'm2', 'm3']));
    expect(row?.memberArticleIds).toHaveLength(3);
  });

  it('a remove with nothing chosen changes nothing', async () => {
    const { storyId } = await seedStory();
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    await act(async () => {
      await result.current.handleConfirmRemove();
    });
    expect(result.current.cards).toHaveLength(3);
    expect((await getTrackedStoryById(storyId))?.memberSnapshots).toHaveLength(3);
  });
});

describe('deleting the story', () => {
  it('the row is gone, the linked topic is retired (not destroyed), and the screen goes to Stories, not back', async () => {
    const { storyId, topicId } = await seedStory();
    const { result, onBack, onDeleted } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));

    await act(() => result.current.setConfirmDelete(true));
    await act(async () => {
      await result.current.handleConfirmDelete();
    });

    expect(await getTrackedStoryById(storyId)).toBeNull();
    const topics = await getAllByNormalizedText(TOPIC_TEXT);
    expect(topics.map((t) => [t.id, t.status])).toEqual([[topicId, 'retired']]);
    // Back would land on whatever opened the story (often For you); a
    // removed story belongs on the Stories list (owner).
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
    expect(result.current.confirmDelete).toBe(false);
  });
});

describe('export', () => {
  it('has one row per member that has an article id, in timeline order', async () => {
    const { storyId } = await seedStory();
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    expect(result.current.exportRows).toEqual([
      { id: 'm3', title: 'Headline m3', language: 'en' },
      { id: 'm2', title: 'Headline m2', language: 'en' },
      { id: 'm1', title: 'Headline m1', language: 'en' },
    ]);
  });

  it('is empty before the timeline loads', async () => {
    const { storyId } = await seedStory();
    const { result } = await open(storyId);
    expect(result.current.exportRows).toEqual([]);
  });
});

describe('copies of one story fold into one entry', () => {
  /** m2 and m3 are two publishers' copies of one story (same storyKey); m1 is another story. */
  async function seedFolded() {
    const { storyId } = await seedStory();
    await trackedStoryService.backfillSnapshotSource(
      storyId,
      new Map([
        ['m2', { storyKey: 'K' }],
        ['m3', { storyKey: 'K' }],
      ]),
    );
    return storyId;
  }

  it('shows one entry for the two copies, counts it as one article, and exports its head only', async () => {
    const storyId = await seedFolded();
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    const folded = result.current.entries.find((e) => e.copies.length === 1)!;
    expect([folded.head.articleId, folded.copies[0].articleId].sort()).toEqual(['m2', 'm3']);
    expect(result.current.exportRows.map((r) => r.id).sort()).toEqual(['m1', folded.head.articleId].sort());
  });

  it('disowning the entry disowns every copy, and the ledger keeps the ids', async () => {
    const storyId = await seedFolded();
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    await act(() => result.current.setConfirmRemove(result.current.entries.find((e) => e.copies.length === 1)!));
    await act(async () => {
      await result.current.handleConfirmRemove();
    });
    expect(result.current.entries.map((e) => e.head.articleId)).toEqual(['m1']);
    const row = await getTrackedStoryById(storyId);
    expect(row?.memberSnapshots.map((s) => s.articleId)).toEqual(['m1']);
    expect(row?.memberArticleIds).toEqual(expect.arrayContaining(['m1', 'm2', 'm3']));
  });

  it('disowning a head with two copies removes all three from the row, none written back by a stale list', async () => {
    const { storyId } = await seedStory();
    await applyUpdates(storyId, { newMemberIds: ['m4'], newSnapshots: [snap('m4', 3)] });
    await trackedStoryService.backfillSnapshotSource(
      storyId,
      new Map([
        ['m2', { storyKey: 'K' }],
        ['m3', { storyKey: 'K' }],
        ['m4', { storyKey: 'K' }],
      ]),
    );
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    await act(() => result.current.setConfirmRemove(result.current.entries.find((e) => e.copies.length === 2)!));
    await act(async () => {
      await result.current.handleConfirmRemove();
    });
    const row = await getTrackedStoryById(storyId);
    expect(row?.memberSnapshots.map((s) => s.articleId)).toEqual(['m1']);
  });
});

describe('keep articles for', () => {
  const HOUR = 3_600_000;
  const recentSnap = (articleId: string, hoursAgo: number): TrackedStoryMemberSnapshot => ({
    articleId,
    title: `Headline ${articleId}`,
    pubDateMs: Date.now() - hoursAgo * HOUR,
    languageCode: 'en',
  });

  it('shortening drops the older articles at once, keeps a bookmarked one and every ledger id', async () => {
    const story = await trackStory({
      stableClusterId: null,
      articleId: 'recent',
      title: 'Headline recent',
      originSurface: 'feed',
      topicText: TOPIC_TEXT,
      keepFor: 'always',
      initialSnapshot: recentSnap('recent', 1),
    });
    await applyUpdates(story.id, {
      newMemberIds: ['old', 'saved-old'],
      newSnapshots: [recentSnap('old', 5 * 24), recentSnap('saved-old', 6 * 24)],
    });
    await saveStandaloneArticle({ _id: 'saved-old', title: 'Headline saved-old' } as NewsArticle);

    const { result } = await open(story.id);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    expect(result.current.keepFor).toBe('always');

    await act(async () => {
      expect(await setStoryKeepFor(story.id, '2d')).toBe(true);
      result.current.onKeepForChanged('2d');
    });
    await waitFor(() => expect(result.current.cards.map((c) => c.articleId)).toEqual(['recent', 'saved-old']));
    expect(result.current.keepFor).toBe('2d');
    const row = await getTrackedStoryById(story.id);
    expect(row?.keepFor).toBe('2d');
    expect(row?.memberArticleIds).toEqual(expect.arrayContaining(['recent', 'old', 'saved-old']));
  });

  it('a story followed before the setting existed (NULL) reads as Always', async () => {
    const { storyId } = await seedStory();
    await act(async () => {
      const r = await getTrackedStoryById(storyId);
      // An old backup restores the column as NULL; no service writes one.
      await database.write(() => r!.update((m) => (m.keepFor = null)));
    });
    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.keepFor).toBe('always'));
  });
});

describe('check gaps', () => {
  it('a stretch Mera could not check becomes a gap row at its date position', async () => {
    const { storyId } = await seedStory();
    const DAY = 86_400_000;
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(T0 - 10 * DAY);
    await stampChecked(storyId);
    now.mockReturnValue(T0 + 2 * DAY);
    await stampChecked(storyId);
    now.mockRestore();

    const { result } = await open(storyId);
    await focus(result);
    await waitFor(() => expect(result.current.cards).toHaveLength(3));
    const kinds = result.current.rows.map((r) => r.kind);
    // m1..m3 are on T0; the gap ended at T0 (two days before the second check), so it sits after them.
    expect(kinds).toEqual(['day', 'card', 'card', 'card', 'gap']);
    expect(result.current.rows[4]).toMatchObject({ kind: 'gap', fromMs: T0 - 10 * DAY, toMs: T0 });
  });
});
