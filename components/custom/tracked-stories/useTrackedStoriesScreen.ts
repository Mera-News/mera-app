import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import { normalizeTopicText } from '@/lib/database/services/topic-service';
import { observeActive } from '@/lib/database/services/tracked-story-service';
import { openFollowTrendingSheet } from '@/components/custom/sheets/sheet-store';
import { toastManager } from '@/lib/toast-manager';
import { deleteTrackedStoryById } from '@/lib/tracking/track-actions';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The Stories page's state: the live followed-story list, the menu and confirm
 *  targets, unfollowing, the one AI line under the rows, and following a
 *  trending row through the preview sheet. */
export function useTrackedStoriesScreen() {
    const { t } = useTranslation();
    const [stories, setStories] = useState<TrackedStoryModel[]>([]);
    const [menuTarget, setMenuTarget] = useState<TrackedStoryModel | null>(null);
    const [confirmTarget, setConfirmTarget] = useState<TrackedStoryModel | null>(null);
    const stopPicked = useRef<TrackedStoryModel | null>(null);

    useEffect(() => {
        const sub = observeActive(['keep_for']).subscribe({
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

    // A trending row: a tap opens the follow preview sheet (Cancel unfollows, Done keeps it).
    const followTrending = useCallback((label: string, search: string) => openFollowTrendingSheet(label, search), []);
    // A trending row already followed is not offered again.
    const followedKeys = useMemo(() => {
        const keys = new Set<string>();
        for (const s of stories) {
            for (const text of [s.topicText, s.llmHeadline, s.fallbackTitle]) if (text) keys.add(normalizeTopicText(text));
        }
        return keys;
    }, [stories]);
    const isTrendingFollowed = useCallback((label: string) => followedKeys.has(normalizeTopicText(label)), [followedKeys]);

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
    };
}
