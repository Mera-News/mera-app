import BlockedBanner from '@/components/custom/BlockedBanner';
import TapPressable from '@/components/custom/cards/TapPressable';
import { confirmDeleteFact } from '@/components/custom/facts/delete-fact';
import FactCard from '@/components/custom/facts/FactCard';
import { openFactPage } from '@/components/custom/facts/open-fact-page';
import { useFactCards } from '@/components/custom/facts/use-fact-cards';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import AddRow from '@/components/custom/for-you/AddRow';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import { chatContextFor } from '@/components/custom/mera-button/mera-pages';
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';
import { useReportSetupBand } from '@/components/custom/setup/use-setup-band';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { authClient } from '@/lib/auth-client';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useSetupOn, useSetupStep } from '@/lib/setup/setup-store';
import { useUserStore } from '@/lib/stores/user-store';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, View, type ViewInstance } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import ConfigRows from './ConfigRows';
import { Group, Row } from './rows';
import { useHubFacts } from './use-hub-data';

interface ProfileHubProps {
    readonly header: PageHeaderBinding;
    /** The visible page of the focused tab: only it works out the numbers and feeds translation. */
    readonly active: boolean;
}

/** Facts shown while folded; one fact past them is shown rather than a row for it. */
const FOLDED = 5;
/** Opened by the reader, until the next launch. */
let openedThisRun = false;
const rememberOpened = () => { openedThisRun = true; };
export const __resetProfileFoldForTests = () => { openedThisRun = false; };

/**
 * For you > Profile: "+ Add a fact", the facts as cards, home first, then newest first (the first
 * five, then "Show N more"), then the Config rows.
 * No name, monogram or greeting (Mera never knows the name). With no facts an
 * example profile stands under the empty words; a tap on it opens the chat.
 * In setup the page opens nothing: "+ Add a fact" and each card's minus work, and the Config rows, the link
 * and the example are left out.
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
    const cardOf = useFactCards('about-you', active);
    const inSetup = useSetupOn();
    // Setup dims all but the add row while this question has no fact.
    const step = useSetupStep();
    const band = useReportSetupBand(active && step === 'facts' && facts?.length === 0);
    const [opened, setOpened] = useState(openedThisRun);
    const folded = !opened && !!facts && facts.length > FOLDED + 1;
    const colors = useColors();
    const open = () => {
        rememberOpened();
        setOpened(true);
    };
    // Only a card added while the page is up fades in: the first list is drawn at rest.
    const [first, setFirst] = useState<ReadonlySet<string> | null>(null);
    if (!first && facts) setFirst(new Set(facts.map((f) => f.id)));

    // A new card lands at or under the top (home stays first): show it, wherever the list was left.
    const newest = facts?.reduce<Fact | undefined>((a, f) => (!a || f.createdAt > a.createdAt ? f : a), undefined)?.id;
    const added = newest && first && !first.has(newest) ? newest : undefined;
    // A new card must not land in the folded part.
    if (added && folded && facts.findIndex((f) => f.id === added) >= FOLDED) open();
    useEffect(() => {
        if (added) listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }, [added]);

    const remove = async (fact: Fact) => {
        if (!(await confirmDeleteFact(fact, t))) return;
        // The card that had screen-reader focus is gone.
        const tag = findNodeHandle(topRef.current);
        if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    };

    const renderItem = ({ item }: { item: Fact }) => (
        <Animated.View
            entering={first && !first.has(item.id) ? appearIn() : undefined}
            exiting={appearOut()}
        >
            <FactCard {...cardOf(item).props} onPress={inSetup ? undefined : () => openFactPage(item)} onRemove={() => void remove(item)} />
        </Animated.View>
    );

    return (
        <Animated.FlatList
            ref={listRef}
            testID="profile-hub"
            data={(folded ? facts.slice(0, FOLDED) : facts) ?? []}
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
                    <View {...band} collapsable={false}>
                        <AddRow label={t('facts.addFact')} onPress={openAddFactSheet} testID="profile-facts-add" />
                    </View>
                </View>
            }
            ListFooterComponent={
                facts ? (
                    <>
                        {folded ? (
                            <Group card testID="profile-facts-fold" style={{ marginBottom: 12 }}>
                                <Row
                                    testID="profile-facts-more"
                                    title={t('factCheck.showMoreSources', { count: facts.length - FOLDED })}
                                    onPress={open}
                                    expanded={false}
                                    hideChevron
                                    trailing={<MaterialIcons name="expand-more" size={18} color={colors.ink3} />}
                                />
                            </Group>
                        ) : null}
                        {inSetup ? null : <ConfigRows />}
                    </>
                ) : undefined
            }
            ListEmptyComponent={
                facts ? (
                    <>
                        <ForYouEmptyState
                            testID="profile-facts-empty"
                            body={t('you.profile.factsEmpty')}
                            action={inSetup ? undefined : { label: t('interests.learnAbout'), onPress: () => openTutorial('facts'), testID: 'facts-empty-learn' }}
                        />
                        {inSetup ? null : (
                            <TapPressable
                                testID="profile-facts-sample"
                                accessibilityRole="button"
                                accessibilityLabel={t('tutorials.askMera')}
                                onPress={() => openMeraChat(chatContextFor('profile'))}
                                style={{ paddingVertical: 20 }}
                            >
                                <ChatSample />
                            </TapPressable>
                        )}
                    </>
                ) : undefined
            }
        />
    );
};

export default ProfileHub;
