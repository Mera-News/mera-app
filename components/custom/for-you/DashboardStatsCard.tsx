// The feed's ONE counts card (FinalFeed #1, FinalFeedStatus #1-5): the FIRST
// item of the Feed list in both views (`useStatsCardItem`, the list header),
// so a page swipe carries it like any card. When it shows and whether it is
// open live in feed-status-card.ts. There
// is never an overlay and never two. The chevron opens the details INSIDE the
// card, their height animated on the UI thread (`ExpandingDetails`). The Mera
// mark leads the sentence (`StatusMark`), moving while a run is in flight: the
// Feed header has no status icon any more, so this is the Feed's "working".
//
// ONE layout for every state (owner). Level 1, the lead row: the Mera mark,
// a sentence and the ⌄. The sentence is the day's counts ("being analysed"
// while syncing), or the status line at zero articles (a light sweeps across
// it while a sync runs), or a state's own sentence (card-state.ts): the daily
// limit (when articles unlock), a scoring problem, nothing fetched, nothing
// analysed, nothing relevant, or offline, as plain text (no links, owner).
// Level 2, under the ⌄ and INSIDE the card: FeedStatusDetails (its Stage row
// names the limit or the problem), then FeedStatusActions (Read on this phone
// and Show all articles at the limit, Try now on a problem). At the limit,
// level 1 also carries the gap bar and the ONE upgrade button
// (ReadHoldUpgradeButton), under the lead row, outside the chevron.
//
// No announcement here: FeedScreen announces the capped and error states.

import FirstFeedCard, { useFirstFeedVisible } from '@/components/custom/for-you/FirstFeedCard';
import FeedViewChip from '@/components/custom/feed/FeedViewChip';
import { Pressable } from '@/components/ui/pressable';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { setStatusCardExpanded, statsCardShown, useFeedStatusCard } from './feed-status-card';
import MeraLogo from '@/components/custom/MeraLogo';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { ShimmerText } from '@/components/ui/shimmer';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import FeedStatsSentence from './FeedStatsSentence';
import FeedStatusDetails, { AnalysingProgress, FeedStatusActions, ReadHoldFooter } from './FeedStatusDetails';
import { markSizeFor, markTone, type MarkTone } from './card-state';
import { useFeedIssue, useStatsCardLead } from './use-stats-card-lead';
import CardRow, { CARD_RADIUS, CARD_ROW_PAD, CARD_TEXT_END, CARD_TEXT_START } from '@/components/custom/feed/CardRow';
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
 *  is in flight, a still frame when idle. MeraLogo itself holds still in Lite,
 *  under Reduce Motion and off screen. */
function StatusMark({ working, size, tone }: { working: boolean; size: number; tone: MarkTone }) {
    const colors = useColors();
    // MeraLogo centres its glyph in a square box, so centring the box in the
    // row's icon slot centres the hexagon on the slot (the shortcut tile's
    // centre); a mark taller than the 40pt slot overflows it, unclipped.
    return (
        // The id marks the orange (alert) mark only, so a device flow can tell the two tones apart.
        <View testID={tone === 'alert' ? 'feed-status-lead-mark' : undefined}>
            <MeraLogo size={size} color={tone === 'alert' ? colors.accentMark : colors.ink} animated={working} />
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
    // The first-feed privacy card leads (D9). It is its own gate: the first run shows no counts card yet.
    // shortcut: this instance only gates the header; dismissing inside the card leaves an empty zero-height header until the next mount.
    const [intro] = useFirstFeedVisible();
    // One element per state, so the list header is not re-rendered per render.
    return useMemo(
        () =>
            shown || intro ? (
                <>
                    {intro ? <FirstFeedCard /> : null}
                    {shown ? <DashboardStatsCard testID="feed-status-card" /> : null}
                </>
            ) : null,
        [shown, intro],
    );
}

export const DashboardStatsCard: React.FC<DashboardStatsCardProps> = ({ testID = 'dashboard-stats-card' }) => {
    const { t } = useTranslation();
    const { mode, outageLanes, articleCount, state, zeroText, stateLabel, processing, gap, upsell } = useStatsCardLead();
    // Level 1 owns the hold's upgrade (owner): the gap bar and the one button.
    const upgradeFrom = useUpgradeFrom();
    const expanded = useFeedStatusCard((s) => s.expanded);

    const colors = useColors();
    // The sentence block's height sizes the mark (markSizeFor).
    const [textHeight, setTextHeight] = useState(0);
    const onTextLayout = useCallback((e: LayoutChangeEvent) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setTextHeight((prev) => (prev === h ? prev : h));
    }, []);

    const [helpOpen, setHelpOpen] = useState(false);
    const openHelp = useCallback(() => setHelpOpen(true), []);
    const closeHelp = useCallback(() => setHelpOpen(false), []);
    const toggle = useCallback(() => setStatusCardExpanded(!useFeedStatusCard.getState().expanded), []);

    // With counts to show, the card LEADS with the sentence, collapsed and
    // expanded (the details' Stage row already says the state). At zero the
    // sentence says nothing, so then the status line leads.
    const countsTop = articleCount > 0;
    const details = (
        <ExpandingDetails open={expanded}>
            <FeedStatusDetails mode={mode} />
            {processing && state !== 'outage' ? <AnalysingProgress /> : null}
            <FeedStatusActions mode={mode} />
            {/* The reset time is the panel's LAST line in the hold, so it is never lost. */}
            {mode === 'limited' ? <ReadHoldFooter /> : null}
        </ExpandingDetails>
    );

    return (
        <View className="mb-2" testID={`${testID}-anchor`}>
            {/* The shortcut cards' geometry (CardRow; owner: the cards look
                identical): their radius, their 1pt edge and the same row, so
                text, icon centre and chevron line up with the shortcuts. */}
            <View
                testID={testID}
                style={{ borderRadius: CARD_RADIUS, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}
            >
                    <>
                        {/* A hidden visual (CardRow) under a CHILDLESS labelled
                            button: a glyph inside a button surfaces on iOS as
                            its own StaticText (captured class, ux2). */}
                        <View style={styles.leadRow}>
                            <View style={styles.leadMain}>
                                <CardRow
                                    icon={<StatusMark working={processing} size={markSizeFor(textHeight)} tone={markTone(state)} />}
                                    chevron={
                                        <MaterialIcons
                                            name={expanded ? 'expand-less' : 'expand-more'}
                                            size={22}
                                            color={colors.ink}
                                        />
                                    }
                                    onTextLayout={onTextLayout}
                                >
                                        {zeroText ? (
                                            <Text
                                                size="sm"
                                                className="text-ink font-medium"
                                                style={TABULAR}
                                                testID="feed-status-lead"
                                            >
                                                {zeroText}
                                            </Text>
                                        ) : countsTop ? (
                                            <FeedStatsSentence syncing={processing} className="text-ink font-medium" testID="feed-status-lead" />
                                        ) : (
                                            <StatusLine label={stateLabel} syncing={processing} />
                                        )}
                                </CardRow>
                            <Pressable
                                onPress={toggle}
                                accessibilityRole="button"
                                accessibilityState={{ expanded }}
                                accessibilityLabel={`${zeroText ?? stateLabel}. ${t(
                                    expanded ? 'feedStatus.collapseA11y' : 'feedStatus.expandA11y',
                                )}`}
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
                    </>
            </View>
            {state === 'outage' ? <OutageHelpModal open={helpOpen} onClose={closeHelp} /> : null}
        </View>
    );
};

const styles = StyleSheet.create({
    // fontSize with its own lineHeight (the ui Text clipping trap).
    line: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
    detailsClip: { overflow: 'hidden' },
    // The lead row, then the View chip at its right end (collapsed or open).
    leadRow: { flexDirection: 'row', alignItems: 'center' },
    leadMain: { flex: 1, minWidth: 0 },
    chip: { paddingRight: CARD_ROW_PAD },
    // Under the lead row, on its text column; the row above brings the gap.
    holdBlock: { paddingLeft: CARD_TEXT_START, paddingRight: CARD_TEXT_END, paddingBottom: CARD_ROW_PAD, gap: 12 },
    gapBar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden' },
    // The details keep the card's padding: the row's 12pt at the sides and
    // below (the row above brings its own).
    detailsBody: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        paddingHorizontal: CARD_ROW_PAD,
        paddingBottom: CARD_ROW_PAD,
    },
});

export default DashboardStatsCard;
