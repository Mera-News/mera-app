import BlockedBanner from '@/components/custom/BlockedBanner';
import TapPressable from '@/components/custom/cards/TapPressable';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { chatContextFor } from '@/components/custom/mera-button/mera-pages';
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { openFactPage } from '@/components/custom/facts/open-fact-page';
import { sentenceCase } from '@/components/custom/facts/sentence-case';
import { composeLocationLabel, roleMeta } from '@/components/custom/locations/location-display';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { useAdjustedSources } from '@/components/custom/publication-preferences/use-adjusted-sources';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import { Text } from '@/components/ui/text';
import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { authClient } from '@/lib/auth-client';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useUserStore } from '@/lib/stores/user-store';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { router, type Href } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';
import { Badge, Group, GroupLabel, Row, ViewAll } from './rows';
import { useActiveTopicTexts, useHubFacts, useHubPlaces } from './use-hub-data';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';

/** Profile's screens, pushed inside the For you tab's stack. */
type ProfileScreen = 'facts' | 'locations' | 'sources' | 'activity';
const openProfileScreen = (screen: ProfileScreen) => router.push(`/logged-in/app_container/feed/${screen}` as Href);

/** A section label with its count, or an action, on the right. */
const SectionLabel: React.FC<{ readonly title: string; readonly count?: number; readonly action?: React.ReactNode }> = ({ title, count, action }) => {
    const colors = useColors();
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <GroupLabel>{title}</GroupLabel>
            {action ?? (count ? (
                <Text style={{ color: colors.ink3, fontSize: 13, lineHeight: 18, marginTop: 14, marginBottom: 6, marginStart: 4, marginEnd: 16 }}>{count}</Text>
            ) : null)}
        </View>
    );
};

/** "+ Add a fact" on the Facts label: opens the Add a fact sheet. */
const AddFactLink: React.FC = () => {
    const { t } = useTranslation();
    const colors = useColors();
    return (
        <Pressable
            testID="profile-facts-add"
            accessibilityRole="button"
            onPress={openAddFactSheet}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, marginEnd: 12 }}
        >
            <MaterialIcons name="add" size={18} color={colors.accentText} />
            <Text style={{ color: colors.accentText, fontSize: 15, lineHeight: 21, fontWeight: '600' }}>{t('facts.addFact')}</Text>
        </Pressable>
    );
};

/** Facts shown before View all (owner: 4); places stay at 2. */
const FACTS_SHOWN = 4;
const SHOWN = 2;

const FactRow: React.FC<{ readonly fact: Fact }> = ({ fact }) => {
    const { t } = useTranslation();
    const count = useActiveTopicTexts(fact.id).length;
    return (
        <Row
            testID={`profile-fact-${fact.id}`}
            title={sentenceCase(fact.statement)}
            translatable
            value={t('you.profile.topicCount', { count })}
            onPress={() => openFactPage(fact)}
            hideChevron
        />
    );
};

interface ProfileHubProps {
    readonly header: PageHeaderBinding;
    /** The visible page of the focused tab: only it feeds the translation scheduler. */
    readonly active: boolean;
}

/**
 * For you > Profile: what Mera knows about you, a few of each with View all.
 * Facts and Places always render (their empty lines say how they fill).
 * Tidy-up suggestions are cards in Library > Inbox, not here.
 *
 * No name, monogram or greeting (Mera never knows the name). With no facts the
 * Facts card shows an example profile (owner); a tap on it opens the chat.
 */
const ProfileHub: React.FC<ProfileHubProps> = ({ header, active }) => {
    const { t } = useTranslation();
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.ScrollView>(null);
    const tracked = useTrackedScroll(header.scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    const colors = useColors();
    const endClearance = useListEndClearance();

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
    const places = useHubPlaces();
    const { publications, scopes } = useAdjustedSources();
    const sourceCount = publications.length + scopes.length;

    return (
        <Animated.ScrollView
            ref={listRef}
            testID="profile-hub"
            // The header's handler sends a tick per scroll; rows that land
            // with no scroll (data arriving) need one too, or they stay in
            // English (TranslatableDynamic measures on ticks).
            onScroll={tracked.onScroll}
            onContentSizeChange={() => {
                if (active) notifyScrollTick();
            }}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: header.headerHeight + PAGE_CONTENT_GAP, paddingHorizontal: PAGE_SIDE_INSET, paddingBottom: endClearance, gap: 10 }}
        >
            {userPersona?.blockedByLlm ? <BlockedBanner reason={userPersona.blockedByLlmReason} /> : null}

            <SectionLabel title={t('you.profile.facts')} action={<AddFactLink />} />
            <Group card testID="profile-card-facts">
                {facts && facts.length === 0 ? (
                    <Row testID="profile-facts-empty" title={t('you.profile.factsEmpty')} titleColor={colors.ink2} />
                ) : null}
                {facts && facts.length === 0 ? (
                    <TapPressable
                        testID="profile-facts-sample"
                        accessibilityRole="button"
                        accessibilityLabel={t('tutorials.askMera')}
                        onPress={() => openMeraChat(chatContextFor('profile'))}
                        style={{ paddingVertical: 20 }}
                    >
                        <ChatSample kind="profile" />
                    </TapPressable>
                ) : null}
                {(facts ?? []).slice(0, FACTS_SHOWN).map((fact) => <FactRow key={fact.id} fact={fact} />)}
                {facts && facts.length > 0 ? (
                    <ViewAll
                        testID="profile-facts-view-all"
                        label={t('you.profile.viewAll', { count: facts.length })}
                        onPress={() => openProfileScreen('facts')}
                    />
                ) : null}
            </Group>

            <SectionLabel title={t('you.profile.places')} count={places?.length} />
            <Group card testID="profile-card-places">
                {places && places.length === 0 ? (
                    <Row
                        testID="profile-places-add"
                        title={t('you.profile.placesEmpty')}
                        titleColor={colors.ink2}
                        trailing={
                            <Text style={{ color: colors.accentText, fontSize: 14, fontWeight: '600' }}>{t('you.profile.addCity')}</Text>
                        }
                        onPress={() => openProfileScreen('locations')}
                    />
                ) : null}
                {(places ?? []).slice(0, SHOWN).map((loc) => {
                    const meta = roleMeta(loc.role);
                    return (
                        <Row
                            key={loc.id}
                            testID={`profile-place-${loc.id}`}
                            title={composeLocationLabel(loc)}
                            titleLines={1}
                            trailing={<Badge icon={meta.icon} label={t(`locations.roles.${meta.labelKey}`)} />}
                            onPress={() => openProfileScreen('locations')}
                            hideChevron
                        />
                    );
                })}
                {places && places.length > SHOWN ? (
                    <ViewAll
                        testID="profile-places-view-all"
                        label={t('you.profile.viewAll', { count: places.length })}
                        onPress={() => openProfileScreen('locations')}
                    />
                ) : null}
            </Group>

            <Group card testID="profile-card-lists">
                <Row
                    testID="profile-row-sources"
                    title={t('you.profile.sources')}
                    value={sourceCount > 0 ? t('you.profile.adjusted', { count: sourceCount }) : undefined}
                    subtitle={sourceCount > 0 ? undefined : t('you.profile.sourcesEmpty')}
                    onPress={() => openProfileScreen('sources')}
                />
                <Row testID="profile-row-changes" title={t('you.profile.changes')} onPress={() => openProfileScreen('activity')} />
            </Group>
        </Animated.ScrollView>
    );
};

export default ProfileHub;
