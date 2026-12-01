// The Feed bar (owner, round 3): the FIRST item of the Feed list in both views
// (`useStatsCardItem`, the list header), so it scrolls away and a page swipe
// carries it like any row. When it shows and whether it is open live in
// feed-status-card.ts. There is never an overlay and never two. A slim row,
// no box, a hairline under it: the Mera mark in ink (`StatusMark`, moving while
// a run is in flight: the Feed header has no status icon, so this is the
// Feed's "working"; never red, owner), one status line, the chevron, then the
// View chip at the end.
//
// The status line is ONE line, ellipsized, never wrapped (owner): "N stories
// for you", or a state's short label (`barLineKey`), in ink2 when Mera is
// stuck. The state's full sentence (the daily limit, a scoring problem,
// nothing fetched, "contact support") is the panel's first line under the
// chevron, before the counts sentence (published, analysed, stories, read),
// FeedStatusDetails and FeedStatusActions, so the bar never grows. The
// outage help and, at the limit, the gap bar and the ONE upgrade button
// (ReadHoldUpgradeButton) stay under the bar, outside the chevron.
//
// No announcement here: FeedScreen announces the capped and error states.

import FeedViewChip from '@/components/custom/feed/FeedViewChip';
import { Pressable } from '@/components/ui/pressable';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { setStatusCardExpanded, statsCardShown, useFeedStatusCard } from './feed-status-card';
import MeraLogo from '@/components/custom/MeraLogo';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ShimmerText } from '@/components/ui/shimmer';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import FeedStatsSentence from './FeedStatsSentence';
import FeedStatusDetails, { AnalysingProgress, FeedStatusActions, ReadHoldFooter } from './FeedStatusDetails';
import { markTone } from './card-state';
import { useFeedIssue, useStatsCardLead } from './use-stats-card-lead';
import { useStoryCounts } from './use-story-counts';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { formatCount } from '@/lib/algorithms/format-count';
import { OutageHelp, OutageHelpModal } from './OutageHelp';
import ReadHoldUpgradeButton, { useUpgradeFrom } from './ReadHoldUpgradeButton';




interface DashboardStatsCardProps {
    readonly testID?: string;
}

/** The status line. While a sync runs a soft light sweeps across it
 *  (ShimmerText owns Reduce Motion and Lite). */
function StatusLine({ label, syncing }: { label: string; syncing: boolean }) {
    const colors = useColors();
    const style = [styles.line, { color: colors.ink }];
    return syncing ? (
        <ShimmerText style={styles.line} numberOfLines={1} testID="dashboard-stats-card-state">
            {label}
        </ShimmerText>
    ) : (
        <Text numberOfLines={1} style={style} testID="dashboard-stats-card-state">
            {label}
        </Text>
    );
}

const MARK_SIZE = 16;
const MARK_GAP = 8;
const BAR_PAD = 16;
const TABULAR = { fontVariant: ['tabular-nums' as const] };

/** Expanding and collapsing the details. */
const DETAILS_MOTION = { duration: 250, easing: Easing.out(Easing.cubic) };

/**
 * The details under the chevron. Always mounted, so a tap never pays a mount;
 * laid out at their natural height in an absolute body, and the clip's height
 * runs from 0 to that height on the UI thread with the opacity, so the list
 * under the card slides instead of jumping. Instant in Lite and Reduce Motion.
 */
function ExpandingDetails({ open, children }: { open: boolean; children: React.ReactNode }) {
    const motionAllowed = useMotionAllowed();
    // Written from onLayout and never read back on JS.
    const bodyHeight = useSharedValue(0);
    const shown = useSharedValue(open ? 1 : 0);
    useEffect(() => {
        shown.value = motionAllowed ? withTiming(open ? 1 : 0, DETAILS_MOTION) : open ? 1 : 0;
    }, [open, motionAllowed, shown]);
    const clip = useAnimatedStyle(() => ({ height: bodyHeight.value * shown.value, opacity: shown.value }));
    return (
        <Animated.View
            style={[styles.detailsClip, clip]}
            pointerEvents={open ? 'box-none' : 'none'}
            accessibilityElementsHidden={!open}
            importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
            testID="dashboard-stats-card-details"
        >
            <View
                style={styles.detailsBody}
                onLayout={(e) => {
                    bodyHeight.value = e.nativeEvent.layout.height;
                }}
            >
                {children}
            </View>
        </Animated.View>
    );
}

/** The held card's gap as a bar: what Mera read in the accent, what still
 *  waits on the neutral track. Static (no motion, so Lite needs nothing); its
 *  label is the sentence above it. */
function GapBar({ read, waiting, label }: { read: number; waiting: number; label: string }) {
    const colors = useColors();
    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            accessibilityValue={{ min: 0, max: read + waiting, now: read }}
            testID="feed-status-gap-bar"
            style={[styles.gapBar, { backgroundColor: colors.trackFill }]}
        >
            <View style={{ flex: read, backgroundColor: colors.accent }} />
            <View style={{ flex: waiting }} />
        </View>
    );
}

/** The Mera mark, always at the sentence's start (owner): moving while a run
 *  is in flight, a still frame when idle, in ink in every state. MeraLogo
 *  itself holds still in Lite, under Reduce Motion and off screen. */
function StatusMark({ working, size }: { working: boolean; size: number }) {
    const colors = useColors();
    // MeraLogo centres its glyph in a square box, so centring the box in the
    // row's icon slot centres the hexagon on the slot (the shortcut tile's
    // centre); a mark taller than the 40pt slot overflows it, unclipped.
    return (
        <View>
            <MeraLogo size={size} color={colors.ink} animated={working} />
        </View>
    );
}

/**
 * The Feed list's first item: the card when it shows (`statsCardShown`), else
 * null. `empty` and `hasRows` are the list's own state, so the card is
 * there the moment the page slides in, not after it lands.
 */
export function useStatsCardItem(empty: boolean, hasRows: boolean): React.ReactElement | null {
    const shown = statsCardShown({ issue: useFeedIssue(), empty, hasRows });
    // One element per state, so the list header is not re-rendered per render.
    return useMemo(() => (shown ? <DashboardStatsCard testID="feed-status-card" /> : null), [shown]);
}

export const DashboardStatsCard: React.FC<DashboardStatsCardProps> = ({ testID = 'dashboard-stats-card' }) => {
    const { t } = useTranslation();
    const { storyCount } = useStoryCounts();
    const appLanguage = useAppLanguage();
    const { mode, outageLanes, articleCount, state, zeroText, stateLabel, barKey, barLine, processing, gap, upsell } = useStatsCardLead();
    // Level 1 owns the hold's upgrade (owner): the gap bar and the one button.
    const upgradeFrom = useUpgradeFrom();
    const expanded = useFeedStatusCard((s) => s.expanded);

    const colors = useColors();
    const [helpOpen, setHelpOpen] = useState(false);
    const openHelp = useCallback(() => setHelpOpen(true), []);
    const closeHelp = useCallback(() => setHelpOpen(false), []);
    const toggle = useCallback(() => setStatusCardExpanded(!useFeedStatusCard.getState().expanded), []);

    // The bar's line: a state's short label, else how many stories the Feed
    // lists. With no counts yet, the status label ("being analysed") stays.
    const barStories = barKey === 'stories' || (!barKey && (articleCount > 0 || storyCount > 0));
    const line = barLine ?? (barStories ? t('feed.bar.stories', { count: storyCount, formatted: formatCount(storyCount, appLanguage) }) : stateLabel);
    // The state's full sentence opens the panel, unless the bar already says it.
    const message = zeroText && zeroText !== line ? zeroText : null;
    const lineInk = markTone(state) === 'alert' ? colors.ink2 : colors.ink;
    const details = (
        <ExpandingDetails open={expanded}>
            {message ? (
                <Text size="sm" style={[TABULAR, { color: colors.ink }, styles.message]} testID="feed-status-message">
                    {message}
                </Text>
            ) : null}
            <FeedStatsSentence syncing={processing} className="text-ink-3" testID="feed-status-counts" />
            <FeedStatusDetails mode={mode} />
            {processing && state !== 'outage' ? <AnalysingProgress /> : null}
            <FeedStatusActions mode={mode} />
            {/* The reset time is the panel's LAST line in the hold, so it is never lost. */}
            {mode === 'limited' ? <ReadHoldFooter /> : null}
        </ExpandingDetails>
    );

    return (
        <View testID={`${testID}-anchor`}>
            {/* A slim bar, no box: a hairline under it, nothing else. */}
            <View testID={testID} style={[styles.bar, { borderBottomColor: colors.line }]}>
                {/* A hidden visual under a CHILDLESS labelled button: a glyph
                    inside a button surfaces on iOS as its own StaticText
                    (captured class, ux2). */}
                <View style={styles.leadRow}>
                    <View style={styles.leadMain}>
                        <View style={styles.row} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                            <StatusMark working={processing} size={MARK_SIZE} />
                            <View style={styles.texts}>
                                {barLine || barStories ? (
                                    <Text
                                        size="sm"
                                        className="font-medium"
                                        numberOfLines={1}
                                        ellipsizeMode="tail"
                                        style={[TABULAR, { color: lineInk }]}
                                        testID="feed-status-lead"
                                    >
                                        {line}
                                    </Text>
                                ) : (
                                    <StatusLine label={stateLabel} syncing={processing} />
                                )}
                            </View>
                            <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={22} color={colors.ink} />
                        </View>
                        <Pressable
                            onPress={toggle}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                            accessibilityLabel={`${message ?? line}. ${t(expanded ? 'feedStatus.collapseA11y' : 'feedStatus.expandA11y')}`}
                            testID={`${testID}-toggle`}
                            style={StyleSheet.absoluteFill}
                        />
                    </View>
                    <View style={styles.chip}>
                        <FeedViewChip />
                    </View>
                </View>
                {state === 'outage' ? (
                    <View style={styles.holdBlock}>
                        <OutageHelp lanes={outageLanes} onHelp={openHelp} />
                    </View>
                ) : null}
                {state !== 'outage' && (gap || upgradeFrom) ? (
                    <View style={styles.holdBlock} testID="feed-status-hold-block">
                        {gap && zeroText ? <GapBar read={gap.read} waiting={gap.waiting} label={zeroText} /> : null}
                        {upsell ? (
                            <Text size="sm" className="text-ink" style={TABULAR} testID="feed-status-upsell">
                                {upsell}
                            </Text>
                        ) : null}
                        <ReadHoldUpgradeButton testID="feed-status-upgrade" />
                    </View>
                ) : null}
                {details}
            </View>
            {state === 'outage' ? <OutageHelpModal open={helpOpen} onClose={closeHelp} /> : null}
        </View>
    );
};

const styles = StyleSheet.create({
    // fontSize with its own lineHeight (the ui Text clipping trap).
    line: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
    detailsClip: { overflow: 'hidden' },
    message: { paddingBottom: 8 },
    // The slim bar (owner): no fill, border or radius; a hairline under it.
    bar: { borderBottomWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
    leadRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
    leadMain: { flex: 1, minWidth: 0, justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: MARK_GAP, paddingLeft: BAR_PAD, minHeight: 44 },
    texts: { flex: 1, minWidth: 0 },
    chip: { paddingHorizontal: 8 },
    // Under the bar, on its text column.
    holdBlock: { paddingLeft: BAR_PAD + MARK_SIZE + MARK_GAP, paddingRight: BAR_PAD, paddingBottom: 12, gap: 12 },
    gapBar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden' },
    // The details keep the card's padding: the row's 12pt at the sides and
    // below (the row above brings its own).
    detailsBody: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        paddingHorizontal: BAR_PAD,
        paddingBottom: 12,
    },
});

export default DashboardStatsCard;
