import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import type NotificationModel from '@/lib/database/models/Notification';
import { markAllRead, observeAll } from '@/lib/database/services/notification-service';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { useMotionAllowed } from '@/lib/motion-gate';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { NOT_KEPT_NOTICE_TYPES } from './notification-actions';
import { navigateToTabScreen } from '@/components/custom/nav/navigate-to-page';
import { Group, Row } from '@/components/custom/you/rows';
import NotificationRow from './NotificationRow';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';
import { HygieneSuggestionCard, useHygieneSuggestions } from './HygieneSuggestionCard';
import { appearOut } from '@/components/ui/appear/presets';

interface NotificationsScreenProps {
    /** The Library tab's shell header (scroll handler, header height). */
    readonly header: PageHeaderBinding;
    /** The visible page of the focused tab. */
    readonly active: boolean;
}

/**
 * Library > Inbox: one grouped plate of rows (NotificationRow: tone
 * badge, title and age, a two-line preview, delete at the end). A tap does the
 * row's one obvious thing, or opens its sheet when there is a choice or more
 * to read (NotificationSheetHost, mounted in the logged-in layout); delete
 * removes it from this phone at once, no confirm. Seeing the page clears both
 * dots (the Library tab's, unless a fact check also lit it, and this pill),
 * and the seen state never leaves this phone. Empty: one line on what lands
 * here. Always last: the Notification settings row (the Settings stack).
 */
const NotificationsScreen: React.FC<NotificationsScreenProps> = ({ header, active }) => {
    const { t } = useTranslation();
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.FlatList<NotificationModel>>(null);
    const tracked = useTrackedScroll(header.scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    const colors = useColors();
    const endClearance = useListEndClearance();
    // Lite / Reduce Motion: a deleted row fades out and the rows under it do not slide.
    const motion = useMotionAllowed();
    const [rows, setRows] = useState<NotificationModel[]>([]);
    // Tidy-up suggestions are cards above the rows, so their "Tidy up your
    // profile" notice row (still written, for the toast and the dot) is hidden.
    const items = useMemo(() => rows.filter((n) => n.type !== 'hygiene'), [rows]);
    const suggestions = useHygieneSuggestions();
    // Newest first. Rows of types no longer kept (written before Y11, alive
    // for 90 days) stay hidden.
    useEffect(() => {
        const sub = observeAll().subscribe((all) => setRows(all.filter((n) => !NOT_KEPT_NOTICE_TYPES.has(n.type))));
        return () => sub.unsubscribe();
    }, []);

    // Seeing the page clears the dots: mark read while the page is the one on
    // screen, and again when a row lands while it is. Never on unmount: a
    // warmed neighbour that was never shown must not clear anything. Keyed on
    // "any unread", so the write's own re-emit cannot loop.
    // Hidden hygiene rows count too: they light the dot.
    const hasUnread = rows.some((n) => n.status === 'unread');
    useEffect(() => {
        if (active && hasUnread) void markAllRead();
    }, [active, hasUnread]);

    const renderItem = useCallback(
        ({ item, index }: { item: NotificationModel; index: number }) => (
            <NotificationRow n={item} first={index === 0} last={index === items.length - 1} />
        ),
        [items.length],
    );

    const empty = (
        <Appear testID="notifications-empty" style={{ marginHorizontal: PAGE_SIDE_INSET, gap: 6 }}>
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>{t('notificationCenter.empty')}</Text>
            <Text style={{ color: colors.ink2, fontSize: 14, lineHeight: 20 }}>{t('notificationCenter.emptyBody')}</Text>
        </Appear>
    );

    const footer = (
        <Group style={{ marginHorizontal: PAGE_SIDE_INSET, marginTop: 12 }}>
            <Row
                testID="notifications-settings-row"
                leadingIcon="notifications-none"
                title={t('notificationCenter.settingsLink')}
                onPress={() => navigateToTabScreen('you', 'notifications')}
            />
        </Group>
    );

    return (
        <>
            <Animated.FlatList
                ref={listRef}
                testID="notifications-list"
                data={items}
                keyExtractor={(item) => item.id}
                renderItem={renderItem}
                itemLayoutAnimation={motion ? LinearTransition.duration(150) : undefined}
                ListHeaderComponent={
                    suggestions.items.length > 0 ? (
                        <View testID="hygiene-suggestions">
                            {suggestions.items.map((item) => (
                                <Animated.View key={item.id} exiting={appearOut()}>
                                    <HygieneSuggestionCard
                                        item={item}
                                        busy={suggestions.actingId === item.id}
                                        onAccept={suggestions.accept}
                                        onDismiss={suggestions.dismiss}
                                    />
                                </Animated.View>
                            ))}
                        </View>
                    ) : undefined
                }
                ListEmptyComponent={suggestions.items.length > 0 ? undefined : empty}
                ListFooterComponent={footer}
                initialNumToRender={12}
                showsVerticalScrollIndicator={false}
                onScroll={tracked.onScroll}
                scrollEventThrottle={16}
                // Rows that land with no scroll still need a tick to be measured
                // (scroll-tick-coverage guard).
                onContentSizeChange={() => {
                    if (active) notifyScrollTick();
                }}
                contentContainerStyle={{ paddingTop: header.headerHeight + PAGE_CONTENT_GAP, paddingBottom: endClearance }}
            />
        </>
    );
};

export default NotificationsScreen;
