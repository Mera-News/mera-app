import AiDisclosureCaption from '@/components/custom/AiDisclosureCaption';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { MaterialIcons } from '@expo/vector-icons';
import RelevanceChip from '@/components/custom/RelevanceChip';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useMatchedFacts } from '@/components/custom/cards/FactChips';
import { factsLine } from '@/lib/algorithms/facts-line';
import { Box } from '@/components/ui/box';
import { HStack } from '@/components/ui/hstack';
import { Text } from '@/components/ui/text';
import { bandOf } from '@/lib/news-harness/feed-select/ownership';
import { useColors, type ThemeColors } from '@/lib/theme/tokens';
import { primaryStatement } from '@/lib/stores/fact-rows-selector';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { noteBoxState, type NoteBoxState, type ReasonNotePendingMode } from '@/components/custom/cards/note-pending-mode';
import { TYPE_SCALE } from '@/lib/algorithms/scale';
import { maxFontSizeMultiplierFor } from '@/lib/algorithms/policy';
import { scaledTypeStyle, useTextScale } from '@/lib/typography/TextScaleContext';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { appearIn, appearOut } from '@/components/ui/appear/presets';

export { notePendingMode, type ReasonNotePendingMode } from '@/components/custom/cards/note-pending-mode';

interface ReasonNoteProps {
    /** Persisted relevance, drives the priority chip. */
    relevance: number;
    /** Mera's note. Empty while it is still pending. */
    reason: string;
    testID?: string;
    /** The note as displayed (it may be translated), for the card's spoken label. */
    onNoteDisplayChange?: (text: string, translationFailed: boolean) => void;
    /** The pending state (see {@link notePendingMode}). Applies only while
     *  `reason` is empty. */
    pendingMode?: ReasonNotePendingMode;
    /** Mera is writing this row's note right now: the pen beside "Writing the reason" moves. */
    writingNow?: boolean;
    /** The `held` line (why and when Mera writes the note), resolved once
     *  by the host's list from its one `useReadHeld`. */
    heldLine?: string;
    /** The host speaks the pending state in its own label (the Feed card's
     *  root), so the slot is hidden from VoiceOver and TalkBack. */
    pendingSpokenByHost?: boolean;
    /** The suggestion's `userTopicIds`: the facts the waiting line names. */
    topicIds?: string[] | null;
    /** The Feed card's fixed note box: this many lines high whatever the note's length; a longer
     *  note is drawn smaller, never cut (owner). The detail screen omits it. */
    maxNoteLines?: number;
    /** Size the box up front, in the no-note states too, so a note landing under
     *  the reader never changes the card's height. */
    reserveNoteLines?: number;
    /** Mera read the row and scored it below its bar (`showsBelowGate`): no
     *  note is owed, so the caption says so instead of a failure. */
    belowGate?: boolean;
    /** Detail screen only: a translated note ends with the plain translate glyph. */
    showTranslatedGlyph?: boolean;
}

/** Space above and below the badge row. */
const BADGE_ROW_PADDING = 6;
/** The priority chip's height at text scale 1 (11/16 text + 4pt padding). */
const CHIP_HEIGHT = 24;
/** The note box's left rule takes the level's colour (owner): Emergency and
 *  High the crimson mark, Medium warning amber, Low and below the quiet line
 *  grey. A mark, never text; the chip's word carries the level. */
export function noteRuleColor(relevance: number, c: Pick<ThemeColors, 'accentMark' | 'warning' | 'line'>): string {
    const band = relevance < 0 ? null : bandOf(relevance);
    if (band === 'EMERGENCY' || band === 'HIGH') return c.accentMark;
    return band === 'MEDIUM' ? c.warning : c.line;
}

/** The note box: a grey `surface` panel, square on the rule side. The level's rule is its own
 *  view beside it (see {@link NoteWithRule}): a border on a rounded view smears its colour along
 *  the edges under the press transform. The writing state's rule is a quiet hairline. */
function useNotePanel(writing = false, relevance = 0) {
    const c = useColors();
    return {
        ink: c.ink,
        ai: c.ink2,
        ruleColor: writing ? c.line : noteRuleColor(relevance, c),
        boxStyle: {
            flex: 1,
            backgroundColor: c.surface,
            borderTopRightRadius: 10,
            borderBottomRightRadius: 10,
        },
    };
}

/** The 2pt rule, then the box beside it. */
const NoteWithRule: React.FC<{ ruleColor: string; testID?: string; children: React.ReactNode }> = ({ ruleColor, testID, children }) => (
    <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 2, backgroundColor: ruleColor }} testID={testID ? `${testID}-rule` : undefined} />
        {children}
    </View>
);

/** The note's type token; the reserved height is counted in its lines. */
const NOTE_TOKEN = 'sm' as const;

/** One line of the note, in points, as it will actually render: the token's
 *  line height at the in-app text scale, times the OS font scale (RN scales
 *  `lineHeight` with it when font scaling is allowed). */
function useNoteLineHeight(): number {
    const scale = useTextScale();
    const { fontScale } = useWindowDimensions();
    const lineHeight = scaledTypeStyle(NOTE_TOKEN, scale)?.lineHeight ?? TYPE_SCALE[NOTE_TOKEN].lineHeight;
    return lineHeight * Math.min(fontScale || 1, maxFontSizeMultiplierFor('content', scale) ?? Infinity);
}

/** Below this the fit gives up; a 200-character note settles well above it. */
const MIN_FIT = 0.3;

/**
 * Draws the note at its own size, and smaller while it is taller than `height`.
 * The text is never clamped, so its natural height is what `onLayout` reports.
 */
const FitNote: React.FC<{
    height: number;
    /** A new key starts the fit again at full size. */
    fitKey: string;
    children: (fit: { fontSize?: number; lineHeight?: number }) => React.ReactNode;
}> = ({ height, fitKey, children }) => {
    const scale = useTextScale();
    const [fit, setFit] = useState({ key: fitKey, k: 1 });
    const k = fit.key === fitKey ? fit.k : 1;
    const base = scaledTypeStyle(NOTE_TOKEN, scale);
    const size = {
        fontSize: (base?.fontSize ?? TYPE_SCALE[NOTE_TOKEN].fontSize) * k,
        lineHeight: (base?.lineHeight ?? TYPE_SCALE[NOTE_TOKEN].lineHeight) * k,
    };
    const shrink = (h: number, from: number) => {
        if (h <= height + 0.5 || from <= MIN_FIT) return;
        setFit({ key: fitKey, k: Math.max(MIN_FIT, from * Math.min(0.96, Math.sqrt(height / h))) });
    };
    // A new text can be laid out before its key arrives here (TranslatableDynamic reports it after the
    // commit). Its shrink then belongs to the old key, and the same height is never reported twice.
    const reported = useRef(0);
    useEffect(() => {
        shrink(reported.current, 1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fitKey]);
    return (
        <View
            testID="note-fit"
            onLayout={(e) => {
                reported.current = e.nativeEvent.layout.height;
                shrink(reported.current, k);
            }}
        >
            {children(k === 1 ? {} : size)}
        </View>
    );
};

/** Under the badge row: centres the words in what the fixed Feed box leaves (owner). Grow only,
 *  so words taller than that run down, never up over the row. No effect at natural height. */
const NOTE_BODY_STYLE = { flexGrow: 1, justifyContent: 'center' } as const;

/**
 * The AI note block, ONE layout for the Feed card and the detail screen.
 *
 *   writing   [priority] .................. Matches your facts
 *             Fact One · Fact Two
 *             Please wait while Mera writes the reason.
 *   no note   [priority] .................. Matches your facts   (Skip notes)
 *             Fact One · Fact Two
 *   note      [priority] ..................... [✦ AI-generated]
 *             Mera's note, full width.
 *   held      [priority] ...... Today's reading is used up, so Mera will
 *                               write this note after 01:00 tomorrow.
 *
 * The chip shows as soon as the row has a relevance, in every state (owner,
 * 2026-10-20: a score that exists is shown, it does not wait for the note).
 * When the note lands in a MOUNTED box (never on mount, never on a remount or
 * a translation swap), the wait lifts away and the words rise in one by one;
 * Reduce Motion, Lite, a translated app and scripts without spaces get the
 * whole note fading in instead.
 */
/** The caption's icon per state, beside its words like the AI caption's sparkle. Decorative. Writing
 *  draws the pen glyph instead. */
const NOTE_STATE_GLYPH: Record<Exclude<NoteBoxState, 'writing'>, keyof typeof MaterialIcons.glyphMap> = {
    paused: 'pause-circle-outline',
    off: 'toggle-off',
    failed: 'error-outline',
    discarded: 'filter-alt',
};

/**
 * No AI note: the relevance chip with a caption saying why (writing, paused for
 * the day, Skip notes on, the note failed, or below Mera's bar), then the matched facts as one
 * Title Case line joined by middle dots (wraps, never cut). Paused also says
 * when the note will come. Only an AI note carries the AI-generated caption.
 */
const FactsNote: React.FC<{
    relevance: number;
    topicIds?: string[] | null;
    state: NoteBoxState;
    heldLine?: string;
    testID?: string;
    hideSlot: object | null;
    minHeight?: number;
    writingNow: boolean;
}> = ({ relevance, topicIds, state, heldLine, testID, hideSlot, minHeight, writingNow }) => {
    const { t } = useTranslation();
    const note = useNotePanel(state === 'writing', relevance);
    const line = factsLine(useMatchedFacts(topicIds).map((f) => primaryStatement(f.statement)));
    // A suggestion scored "irrelevant" (below Mera's bar) was never owed a note,
    // so the failed caption would be false. Show the chip and facts alone.
    const suppressFailedCaption = state === 'failed' && bandOf(relevance) === 'SUB_GATE';
    return (
        <NoteWithRule ruleColor={note.ruleColor} testID={testID}>
        <Box testID={testID} className="px-3 pb-3" style={{ ...note.boxStyle, paddingTop: 12 - BADGE_ROW_PADDING, minHeight }}>
            <HStack
                className="items-center justify-between"
                space="md"
                style={{ paddingVertical: BADGE_ROW_PADDING }}
                testID={testID ? `${testID}-badge-row` : undefined}
            >
                <RelevanceChip relevance={relevance} />
                {!suppressFailedCaption ? (
                    <Animated.View
                        exiting={state === 'writing' ? appearOut() : undefined}
                        style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        {...hideSlot}
                    >
                        {state === 'writing' ? (
                            <StateGlyph kind="pen" size={12} color={note.ai} moving={writingNow} />
                        ) : (
                            <MaterialIcons name={NOTE_STATE_GLYPH[state]} size={11} color={note.ai} {...DECORATIVE_ICON_A11Y} />
                        )}
                        <Text
                            size="2xs"
                            style={{ color: note.ai, textAlign: 'right', flexShrink: 1 }}
                            testID={testID ? `${testID}-${state}` : undefined}
                        >
                            {t(`feed.noteState.${state}`)}
                        </Text>
                    </Animated.View>
                ) : null}
            </HStack>
            <View style={NOTE_BODY_STYLE} testID={testID ? `${testID}-body` : undefined}>
                {line ? (
                    <View testID={testID ? `${testID}-facts` : undefined}>
                        <TranslatableDynamic
                            text={line}
                            size={NOTE_TOKEN}
                            bold
                            style={{ color: note.ink, marginTop: 4 }}
                            failedGlyph="decorative"
                        />
                    </View>
                ) : null}
                {state === 'paused' && heldLine ? (
                    <Text size={NOTE_TOKEN} style={{ color: note.ink, marginTop: 4 }} testID={testID ? `${testID}-held` : undefined}>
                        {heldLine}
                    </Text>
                ) : null}
            </View>
        </Box>
        </NoteWithRule>
    );
};

const ReasonNote: React.FC<ReasonNoteProps> = ({
    relevance,
    reason,
    testID,
    onNoteDisplayChange,
    pendingMode,
    writingNow = false,
    heldLine,
    pendingSpokenByHost = false,
    topicIds,
    maxNoteLines,
    reserveNoteLines,
    belowGate = false,
    showTranslatedGlyph = false,
}) => {
    const { t } = useTranslation();
    const lineHeight = useNoteLineHeight();
    const note = useNotePanel(false, relevance);
    const pending = !reason ? pendingMode : undefined;
    const skipNotes = useMeraProtocolStore((st) => st.skipNotes);

    // An in-mount transition only: a box first drawn with its note never
    // animates (virtualised remounts, a translation swap).
    const [sawWriting, setSawWriting] = useState(pending === 'writing');
    if (pending === 'writing' && !sawWriting) setSawWriting(true);
    const revealing = !!reason && sawWriting;

    // Fixed box on the Feed: badge row + the note's lines, scaled with the
    // text, so writing, note and held all draw the same height.
    const fixedLines = reserveNoteLines ?? (reason ? maxNoteLines : undefined);
    const [shownNote, setShownNote] = useState(reason);
    const chipHeight = CHIP_HEIGHT * (lineHeight / TYPE_SCALE[NOTE_TOKEN].lineHeight);
    const boxHeight = fixedLines
        ? 12 - BADGE_ROW_PADDING + 2 * BADGE_ROW_PADDING + chipHeight + 4 + fixedLines * lineHeight + 12
        : undefined;
    const hideSlot = pendingSpokenByHost
        ? {
            accessible: false,
            accessibilityElementsHidden: true,
            importantForAccessibility: 'no-hide-descendants' as const,
        }
        : null;

    const boxStyle = {
        ...note.boxStyle,
        paddingTop: 12 - BADGE_ROW_PADDING,
        ...(boxHeight ? { height: boxHeight, overflow: 'hidden' as const } : null),
    };

    // No AI note: the facts that found it, captioned with why.
    if (!reason) {
        return (
            <FactsNote
                relevance={relevance}
                topicIds={topicIds}
                state={noteBoxState(pending, skipNotes, belowGate)}
                heldLine={heldLine}
                testID={testID}
                hideSlot={hideSlot}
                minHeight={boxHeight}
                writingNow={writingNow}
            />
        );
    }

    const noteStyle = { color: note.ink };
    const renderNote = (style: Record<string, unknown>, numberOfLines?: number) => (
        <TranslatableDynamic
            text={reason}
            size={NOTE_TOKEN}
            bold
            numberOfLines={numberOfLines}
            style={style}
            showTranslatedGlyph={showTranslatedGlyph}
            // A host that takes the displayed note (the Feed card) speaks the failure in its own label.
            failedGlyph={onNoteDisplayChange ? 'spokenByHost' : 'button'}
            onDisplayChange={(d) => {
                setShownNote(d.displayedText);
                onNoteDisplayChange?.(d.displayedText, d.translationFailed);
            }}
        />
    );
    return (
        <NoteWithRule ruleColor={note.ruleColor} testID={testID}>
        <Box testID={testID} className="px-3 pb-3" style={boxStyle}>
            <HStack
                className="items-center justify-between"
                space="md"
                style={{ paddingVertical: BADGE_ROW_PADDING }}
                testID={testID ? `${testID}-badge-row` : undefined}
            >
                <RelevanceChip relevance={relevance} />
                <AiDisclosureCaption variant="compact" text={t('aiDisclosure.short')} color={note.ai} />
            </HStack>
            {reason ? (
                <Animated.View
                    style={{ marginTop: 4, ...NOTE_BODY_STYLE }}
                    entering={revealing ? appearIn() : undefined}
                    testID={testID ? `${testID}-text` : undefined}
                >
                    {boxHeight ? (
                        <FitNote height={(fixedLines ?? 0) * lineHeight} fitKey={`${reason}|${shownNote}|${lineHeight}`}>
                            {(fit) => renderNote({ ...noteStyle, ...fit })}
                        </FitNote>
                    ) : renderNote(noteStyle, maxNoteLines)}
                </Animated.View>
            ) : null}
        </Box>
        </NoteWithRule>
    );
};

export default ReasonNote;
