import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import { normalizeTopicText } from '@/lib/database/services/topic-service';
import { observeActive } from '@/lib/database/services/tracked-story-service';
import { followOnboardingStory, unfollowOnboardingStory } from '@/lib/onboarding-data/answers';
import { toastManager } from '@/lib/toast-manager';
import { deleteTrackedStoryById } from '@/lib/tracking/track-actions';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The Stories page's state: the live followed-story list, the menu and confirm
 *  targets, unfollowing, the one AI line under the rows, and following a
 *  Trending now row with one tap. */
export function useTrackedStoriesScreen() {
    const { t } = useTranslation();
    const [stories, setStories] = useState<TrackedStoryModel[]>([]);
    const [menuTarget, setMenuTarget] = useState<TrackedStoryModel | null>(null);
    const [confirmTarget, setConfirmTarget] = useState<TrackedStoryModel | null>(null);
    const stopPicked = useRef<TrackedStoryModel | null>(null);

    useEffect(() => {
        const sub = observeActive().subscribe({
            next: (rows) => setStories(rows),
            error: () => setStories([]),
        });
        return () => sub.unsubscribe();
    }, []);

    const openTimeline = useCallback((story: TrackedStoryModel) => {
        router.push({ pathname: '/logged-in/story-timeline', params: { trackedStoryId: story.id } });
    }, []);

    const handleConfirmUntrack = useCallback(async () => {
        if (!confirmTarget) return;
        const id = confirmTarget.id;
        setConfirmTarget(null);
        // deleteTrackedStoryById, not untrackStory: the latter leaves the linked
        // TOPIC active, so the story's coverage kept being fetched.
        const deleted = await deleteTrackedStoryById(id);
        // The live query drops the row on success; on failure say why it stayed.
        if (!deleted) toastManager.showError(t('errors.somethingWentWrong'), t('trackedStories.deleteFailed'));
    }, [confirmTarget, t]);

    // Trending now: a tap follows at once. The row says Following while it saves, then
    // stays hidden (it is in the followed list above); Undo brings it back.
    const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
    const [followedHere, setFollowedHere] = useState<ReadonlySet<string>>(new Set());
    const busy = useRef(new Set<string>());
    const setWith = (key: string, on: boolean) => (prev: ReadonlySet<string>) => {
        const next = new Set(prev);
        if (on) next.add(key);
        else next.delete(key);
        return next;
    };
    const followTrending = useCallback(async (label: string) => {
        const key = normalizeTopicText(label);
        if (busy.current.has(key)) return;
        busy.current.add(key);
        setSaving(setWith(key, true));
        let result: 'followed' | 'already' | 'skipped' = 'skipped';
        try {
            result = await followOnboardingStory({ label, searchText: label });
        } catch {
            result = 'skipped';
        }
        busy.current.delete(key);
        setSaving(setWith(key, false));
        if (result === 'skipped') {
            toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
            return;
        }
        setFollowedHere(setWith(key, true));
        if (result === 'already') return;
        toastManager.showUndoToast({
            title: t('hygiene.followInsteadDoneTitle', { topic: label }),
            undoLabel: t('articleMenu.undo'),
            undoneTitle: t('feedbackTree.undoneTitle'),
            undoTestID: 'stories-follow-undo',
            onUndo: async () => {
                const undone = await unfollowOnboardingStory(label);
                if (undone) setFollowedHere(setWith(key, false));
                return undone;
            },
        });
    }, [t]);
    // A trending row already followed (here or anywhere) is not offered again.
    const followedKeys = useMemo(() => {
        const keys = new Set(followedHere);
        for (const s of stories) {
            for (const text of [s.topicText, s.llmHeadline, s.fallbackTitle]) if (text) keys.add(normalizeTopicText(text));
        }
        return keys;
    }, [stories, followedHere]);
    const isTrendingFollowed = useCallback((label: string) => followedKeys.has(normalizeTopicText(label)), [followedKeys]);
    const isTrendingSaving = useCallback((label: string) => saving.has(normalizeTopicText(label)), [saving]);

    // EU AI Act Art. 50 transparency: one line under the rows. "All" only
    // when every title on screen is AI-written; a story followed seconds ago
    // still shows its own title while its headline is written. A topic-text
    // title counts as AI-written too (owner), as each row already labels it.
    const llmCount = stories.filter((s) => !!(s.llmHeadline ?? s.topicText)).length;
    const aiNote =
        llmCount === 0
            ? null
            : llmCount === stories.length
              ? t('aiDisclosure.allStoryTitles')
              : t('aiDisclosure.listNote');

    return {
        stories,
        menuTarget,
        setMenuTarget,
        confirmTarget,
        setConfirmTarget,
        stopPicked,
        openTimeline,
        handleConfirmUntrack,
        aiNote,
        followTrending,
        isTrendingFollowed,
        isTrendingSaving,
    };
}
