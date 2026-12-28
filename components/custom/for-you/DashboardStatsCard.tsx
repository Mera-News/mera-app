// The Feed bar (owner, round 3): the FIRST item of the Feed list
// (`useStatsCardItem`, the list header), so it scrolls away and a page swipe
// carries it like any row. When it shows and whether it is open live in
// feed-status-card.ts. There is never an overlay and never two. A slim row,
// no box, a hairline under it: the Mera mark in ink (`StatusMark`, moving while
// a run is in flight: the Feed header has no status icon, so this is the
// Feed's "working"; never red, owner) and one status line. The line has NO
// chevron: the line itself is the button, and the open state is the
// panel below it.
//
// The status line is ONE line, ellipsized, never wrapped (owner): "N stories
// for you", or a state's short label (`barLineKey`), in ink2 when Mera is
// stuck. The state's full sentence (the daily limit, a scoring problem,
// nothing fetched, "contact support") is the panel's first line under the status
// line, before the counts sentence (published, analysed, stories, read),
// FeedStatusDetails and FeedStatusActions, so the bar never grows. The
// outage help and, at the limit, the gap bar and the ONE upgrade button
// (ReadHoldUpgradeButton) stay under the bar, outside the panel.
//
// No announcement here: FeedScreen announces the capped and error states.

import { Pressable } from '@/components/ui/pressable';
import React, { useCallback, useMemo, useState } from 'react';
import { setFeedSort, setStatusCardExpanded, statsCardShown, useFeedStatusCard, type FeedSort } from './feed-status-card';
import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import MeraLogo from '@/components/custom/MeraLogo';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ShimmerText } from '@/components/ui/shimmer';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import Animated from 'react-native-reanimated';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import FeedStatsSentence from './FeedStatsSentence';
import FeedStatusDetails, { AnalysingProgress, FeedStatusActions, ReadHoldFooter } from './FeedStatusDetails';
import { markTone } from './card-state';
import { useFeedIssue, useStatsCardLead } from './use-stats-card-lead';
import { useFeedCounts } from '@/lib/hooks/use-feed-counts';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { formatCount } from '@/lib/algorithms/format-count';
import { OutageHelp, OutageHelpModal } from './OutageHelp';
import ReadHoldUpgradeButton, { useUpgradeFrom } from './ReadHoldUpgradeButton';




interface DashboardStatsCardProps {
    readonly testID?: string;
    /** The list has stories: offer their order at the end of the line. */
    readonly sortable?: boolean;
}

const SORTS: readonly FeedSort[] = ['mera', 'priority', 'newest'];
const SORT_LABEL = {
    mera: 'feed.sortMera',
    priority: 'facts.page.sortPriority',
    newest: 'relatedSort.newest',
} as const satisfies Record<FeedSort, string>;

/** The Feed's order (owner): a sort, never a filter. */
function FeedSortChip() {
    const { t } = useTranslation();
    const sort = useFeedStatusCard((s) => s.sort);
    const labelOf = useCallback((o: FeedSort) => t(SORT_LABEL[o]), [t]);
    return (
        <View style={styles.sort}>
            <InlineChoiceChip options={SORTS} value={sort} labelOf={labelOf} a11yLabelOf={labelOf} onChange={setFeedSort} rowRole="radio" testID="feed-sort" />
        </View>
    );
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

/** The details under the status line: mounted only while open, fading in and out with the
 *  built-in presets. No LinearTransition: a layout animation under the list's
 *  maintainVisibleContentPosition is the pull-to-refresh bug class (see FeedScreen). */
function ExpandingDetails({ open, children }: { open: boolean; children: React.ReactNode }) {
    return open ? (
        <Animated.View entering={appearIn()} exiting={appearOut()} style={styles.detailsBody} testID="dashboard-stats-card-details">
            {children}
        </Animated.View>
    ) : null;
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
    return useMemo(() => (shown ? <DashboardStatsCard testID="feed-status-card" sortable={hasRows} /> : null), [shown, hasRows]);
}

export const DashboardStatsCard: React.FC<DashboardStatsCardProps> = ({ testID = 'dashboard-stats-card', sortable = false }) => {
    const { t } = useTranslation();
    const { articleCount, relevantCount, hasStories } = useFeedCounts();
    const appLanguage = useAppLanguage();
    const { mode, outageLanes, state, zeroText, stateLabel, barKey, barLine, processing, gap, upsell } = useStatsCardLead();
    // Level 1 owns the hold's upgrade (owner): the gap bar and the one button.
    const upgradeFrom = useUpgradeFrom();
    const expanded = useFeedStatusCard((s) => s.expanded);

    const colors = useColors();
    const [helpOpen, setHelpOpen] = useState(false);
    const openHelp = useCallback(() => setHelpOpen(true), []);
    const closeHelp = useCallback(() => setHelpOpen(false), []);
    const toggle = useCallback(() => setStatusCardExpanded(!useFeedStatusCard.getState().expanded), []);

    // The bar's line: a state's short label, else the relevant count. With no
    // counts yet, or a zero above older stories, the status label stays.
    const barStories = relevantCount > 0 || (!hasStories && (barKey === 'stories' || (!barKey && articleCount > 0)));
    const line = barLine ?? (barStories ? t('feed.bar.articles', { count: relevantCount, formatted: formatCount(relevantCount, appLanguage) }) : stateLabel);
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
            <FeedStatsSentence className="text-ink-3" testID="feed-status-counts" />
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
                    {sortable ? <FeedSortChip /> : null}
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
    message: { paddingBottom: 8 },
    // The slim bar (owner): no fill, border or radius; a hairline under it.
    bar: { borderBottomWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
    // Wraps: where the count and the chip do not fit side by side (320pt, large text, a long
    // language) the chip goes under the count, and neither is cut.
    leadRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 44 },
    leadMain: { flexGrow: 1, flexShrink: 1, minWidth: 0, justifyContent: 'center' },
    sort: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', marginStart: 'auto', paddingEnd: BAR_PAD },
    row: { flexDirection: 'row', alignItems: 'center', gap: MARK_GAP, paddingHorizontal: BAR_PAD, minHeight: 44 },
    texts: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
    // Under the bar, on its text column.
    holdBlock: { paddingLeft: BAR_PAD + MARK_SIZE + MARK_GAP, paddingRight: BAR_PAD, paddingBottom: 12, gap: 12 },
    gapBar: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden' },
    // The details keep the card's padding: the row's 12pt at the sides and
    // below (the row above brings its own).
    detailsBody: {
        paddingHorizontal: BAR_PAD,
        paddingBottom: 12,
    },
});

export default DashboardStatsCard;
