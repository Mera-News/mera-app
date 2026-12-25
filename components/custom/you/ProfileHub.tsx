import BlockedBanner from '@/components/custom/BlockedBanner';
import TapPressable from '@/components/custom/cards/TapPressable';
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { useIsFeedProcessing } from '@/components/custom/FeedSyncIndicator';
import { confirmDeleteFact } from '@/components/custom/facts/delete-fact';
import FactCard from '@/components/custom/facts/FactCard';
import { factProgress } from '@/components/custom/facts/fact-progress';
import { articleCount, factStats } from '@/components/custom/facts/fact-stats';
import { openFactPage } from '@/components/custom/facts/open-fact-page';
import { useFactRows } from '@/components/custom/facts/use-fact-rows';
import { useFeedRuns } from '@/components/custom/facts/use-feed-runs';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import AddRow from '@/components/custom/for-you/AddRow';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import { chatContextFor } from '@/components/custom/mera-button/mera-pages';
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import { authClient } from '@/lib/auth-client';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useUserStore } from '@/lib/stores/user-store';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, View, type ViewInstance } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useHubFacts } from './use-hub-data';

interface ProfileHubProps {
    readonly header: PageHeaderBinding;
    /** The visible page of the focused tab: only it works out the numbers and feeds translation. */
    readonly active: boolean;
}

/**
 * For you > About you: "+ Add a fact", then every fact as a card, newest first.
 * No name, monogram or greeting (Mera never knows the name). With no facts an
 * example profile stands under the empty words; a tap on it opens the chat.
 */
const ProfileHub: React.FC<ProfileHubProps> = ({ header, active }) => {
    const { t } = useTranslation();
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.FlatList<Fact>>(null);
    const topRef = useRef<ViewInstance>(null);
    const tracked = useTrackedScroll(header.scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    const endClearance = useListEndClearance();
    const motion = useMotionAllowed();

    // LOCAL identity first, the session only as a fallback (invariant 4): the
    // blocked banner must not vanish on a network wobble.
    const { data: session } = authClient.useSession();
    const localUserId = useUserStore((s) => s.userId);
    const userId = localUserId ?? session?.user?.id;
    const userPersona = useUserStore((s) => s.userPersona);
    const fetchUserPersona = useUserStore((s) => s.fetchUserPersona);
    useEffect(() => {
        if (!userPersona && userId) fetchUserPersona(userId).catch(() => { /* offline */ });
    }, [userId, userPersona, fetchUserPersona]);

    const facts = useHubFacts();
    const numbers = useFactRows('about-you', active);
    const readHeld = useReadHeld();
    const online = useNetworkStore((s) => s.isConnected);
    const running = useIsFeedProcessing();
    const syncing = useSchedulerStore((s) => s.taskCurrentStatus['feed-sync'] === 'running');
    const lastRun = useSchedulerStore((s) => s.taskLastRun['feed-sync'] ?? null);
    const runs = useFeedRuns();
    // Only a card added while the page is up fades in: the first list is drawn at rest.
    const [first, setFirst] = useState<ReadonlySet<string> | null>(null);
    if (!first && facts) setFirst(new Set(facts.map((f) => f.id)));

    // A new card lands on top: show it, wherever the list was left.
    const newest = facts?.[0]?.id;
    useEffect(() => {
        if (newest && first && !first.has(newest)) listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }, [newest, first]);

    const remove = async (fact: Fact) => {
        if (!(await confirmDeleteFact(fact, t))) return;
        // The card that had screen-reader focus is gone.
        const tag = findNodeHandle(topRef.current);
        if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    };

    const renderItem = ({ item }: { item: Fact }) => {
        const row = numbers?.rows.get(item.id);
        const stats = factStats(row, numbers?.read, numbers?.topics.get(item.id));
        const meta = item.metadata as { topics?: unknown[]; topics_settled?: boolean; topics_empty_since?: number } | undefined;
        const progress = factProgress({
            topicsStatus: item.topicsStatus,
            topicsUpdatedAt: item.topicsUpdatedAt,
            createdAt: item.createdAt,
            hasTopics: !!meta?.topics?.length || !!stats?.topics,
            settled: !!meta?.topics_settled,
            emptyTopics: meta?.topics_empty_since != null,
            stats,
            articles: articleCount(row),
            online,
            running: syncing,
            lastRun,
            doneStart: runs.doneStart,
            missedStart: runs.missedStart,
        });
        return (
            <Animated.View
                entering={first && !first.has(item.id) ? appearIn() : undefined}
                exiting={appearOut()}
            >
                <FactCard
                    fact={item}
                    stats={stats}
                    reading={!!stats?.waiting && running && !readHeld.held && online}
                    progress={progress}
                    syncWaits={progress === 'fetching' && !syncing}
                    readsAt={stats?.waiting && readHeld.held ? limitUnlockTime(readHeld.resetAt) : null}
                    onRetry={() => void retryTopicGeneration(item.id, item.statement)}
                    announce={active}
                    onPress={() => openFactPage(item)}
                    onRemove={() => void remove(item)}
                />
            </Animated.View>
        );
    };

    return (
        <Animated.FlatList
            ref={listRef}
            testID="profile-hub"
            data={facts ?? []}
            keyExtractor={(f) => f.id}
            renderItem={renderItem}
            // A fact record mutates in place: a new list is the only sign of it.
            extraData={facts}
            itemLayoutAnimation={motion ? LinearTransition.duration(150) : undefined}
            // The header's handler sends a tick per scroll; rows that land
            // with no scroll (data arriving) need one too, or they stay in
            // English (TranslatableDynamic measures on ticks).
            onScroll={tracked.onScroll}
            onContentSizeChange={() => {
                if (active) notifyScrollTick();
            }}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: header.headerHeight + PAGE_CONTENT_GAP, paddingHorizontal: PAGE_SIDE_INSET, paddingBottom: endClearance }}
            ListHeaderComponent={
                <View ref={topRef} style={{ gap: 10, marginBottom: 12 }}>
                    {userPersona?.blockedByLlm ? <BlockedBanner reason={userPersona.blockedByLlmReason} /> : null}
                    <AddRow label={t('facts.addFact')} onPress={openAddFactSheet} testID="profile-facts-add" />
                </View>
            }
            ListEmptyComponent={
                facts ? (
                    <>
                        <ForYouEmptyState
                            testID="profile-facts-empty"
                            body={t('you.profile.factsEmpty')}
                            action={{ label: t('interests.learnAbout'), onPress: () => openTutorial('facts'), testID: 'facts-empty-learn' }}
                        />
                        <TapPressable
                            testID="profile-facts-sample"
                            accessibilityRole="button"
                            accessibilityLabel={t('tutorials.askMera')}
                            onPress={() => openMeraChat(chatContextFor('profile'))}
                            style={{ paddingVertical: 20 }}
                        >
                            <ChatSample kind="profile" />
                        </TapPressable>
                    </>
                ) : undefined
            }
        />
    );
};

export default ProfileHub;
