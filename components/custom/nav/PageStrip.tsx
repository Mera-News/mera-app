// The tab header: the page names as text tabs (17pt; the open page ink 600,
// the others ink3), then the controls pinned outside the scroller.
//
//  - `title` (Stories, Settings: one page each): the tab's heading, no track,
//    and `trailing` at the row's end.
//  - `segmented` (For you, Library): the shared `SegmentedControl` at its
//    header size, centred in the MEASURED space the side slots leave (owner:
//    the original pills, restored). All names show when they fit, else the
//    selected one's; the fill rides the pager's `progress`.
//  - `scroll` (Explore): TWO rows. The top row is the caller's (`top`: Explore's
//    two sides and its add button, or the add field); the pages sit below it as CHIPS (board
//    35-app-world: 15pt on a 1pt line edge, the open one filled in ink; a
//    country has its flag, a town a place glyph), never text tabs,
//    in one scrolling row that fades by distance from either screen edge, per
//    chip on the UI thread (no JS per scroll frame). A long press shows × on every removable chip and,
//    with `onReorder`, a grip on every chip (in its side padding, so no chip
//    changes width), and lifts the held one to be dragged (use-chip-drag).
//    `inlineRemove` (setup) puts that × inside each removable chip, always.
//  - No ? in the header (owner): it crowded the row's controls.
//  - New content is a 7pt dot, never a count.
//  - Tabs draw 34pt tall in a 44pt frame (padding given back by the row's
//    negative margin, never hitSlop: the scroller clips touches).
//  - VoiceOver: iOS maps `tab` to no trait, so a tab is a button in a tabbar
//    container and its label carries "2 of 5"; Android gets real tab roles.

import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { HEADER_TRACK_HEIGHT, SegmentedControl } from '@/components/ui/segmented-control';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GestureDetector } from 'react-native-gesture-handler';
import { Platform, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import Animated, {
  LinearTransition,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { NoTopEdgeBlur } from '@/components/ui/no-top-edge-blur';
import { useMotionAllowed } from '@/lib/motion-gate';

import { CHIP_GAP, CHIP_ROW_INSET, chipMaxWidth, chipOpacity, LONG_PRESS_MS, revealOffset, type ChipFrame } from './chip-row';
import { headerSideSlots, SIDE_SLOT } from './header-slots';
import { RingButton } from './HelpButton';
import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { moveItem } from '@/lib/navigation/page-order';
import { useColors } from '@/lib/theme/tokens';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { pageTag, type PageId } from './page-registry';
import type { PageDot, PagePill } from './types';
import { DRAG_MS, useChipDrag } from './use-chip-drag';

const GLYPH_HIDDEN = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/** iOS has no tab trait (RN maps `tab` to nothing): button in a tabbar. */
function pillA11yRoles(os: string): { row: 'tabbar' | 'tablist'; pill: 'button' | 'tab' } {
  return os === 'ios' ? { row: 'tabbar', pill: 'button' } : { row: 'tablist', pill: 'tab' };
}
const ROLES = pillA11yRoles(Platform.OS);

const PILL_HEIGHT = 34;
/** Frame padding around a 34pt pill: 44pt touch target. */
const PILL_FRAME_PAD = 5;
const PILL_GAP = 6;
/** A chip's 1pt edge, drawn outside its own box. */
const CHIP_EDGE_PX = 1;
/** Setup: tabs that arrive together come in one after another. */
const ARRIVE_STEP_MS = 100;
/** The inline ×'s touch width: the chip's end pad, the glyph and the gap before it. */
const INLINE_X_WIDTH = 36;
const INLINE_X_SIZE = 14;
/** The grip, drawn over the chip's 14pt start padding. */
const GRIP_SIZE = 16;
/** The tab header's side padding (TabPages). World's row cancels it, so its
 *  scroller spans the screen and a pill fades out before the screen edge. */
export const HEADER_SIDE_PAD = 6;
/** The header, measured from the safe-area top: the track at +5, as tall as
 *  the track (46pt at 1.1x), and the header's bottom 5pt under it (+56). */
export const HEADER_TOP_PAD = 5;
const HEADER_ROW_HEIGHT = HEADER_TRACK_HEIGHT;
export const HEADER_BOTTOM_PAD = 5;
/** The header under the status bar, which setup lights. */
export const HEADER_HEIGHT = HEADER_TOP_PAD + HEADER_ROW_HEIGHT + HEADER_BOTTOM_PAD;
/** Clear space between the track and a side control. */
const TRACK_SIDE_GAP = 4;
/** World's rows start at the page side inset. */
const ROW_START = CHIP_ROW_INSET;

/** Regional-indicator flag from ISO alpha-2 (XK included); '' when invalid. */
export function flagEmoji(alpha2: string): string {
  const a = alpha2.toUpperCase();
  if (!/^[A-Z]{2}$/.test(a)) return '';
  return String.fromCodePoint(...[...a].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

interface PageStripProps {
  readonly tabLabel: string;
  readonly pages: readonly PagePill[];
  readonly activeId: PageId;
  readonly onSelect: (id: PageId) => void;
  /** `scroll` only: the row over the chips. */
  readonly top?: React.ReactNode;
  /** `title` only: the heading, else the tab's name. */
  readonly title?: string;
  /** Default `scroll`. */
  readonly variant?: 'segmented' | 'scroll' | 'title';
  /** `segmented`: the track spans the row (Library). */
  readonly fullWidth?: boolean;
  /** `segmented`: the pager's fractional page index; the selected fill rides it. */
  readonly progress?: SharedValue<number>;
  /** `segmented`: each icon after its name (setup's right-to-left picture). */
  readonly mirrored?: boolean;
  /** Drawn in a 44pt frame at the row's start (the Feed's status icon). */
  readonly leading?: React.ReactNode;
  /** A control at the row's end (the Feed's bell). Segmented rows balance it with an empty slot at the start. */
  readonly trailing?: React.ReactNode;
  /** A long press on a chip (Explore: remove mode on). */
  readonly onLongPressPill?: (id: PageId) => void;
  /** Explore: remove mode is on, so removable chips show ×. */
  readonly removing?: boolean;
  readonly removable?: (id: PageId) => boolean;
  readonly onRemovePill?: (id: PageId) => void;
  /** Explore: a held chip can be dragged; called with the new order on the drop. */
  readonly onReorder?: (ids: PageId[]) => void;
  /** Setup: every removable chip carries × after its name, always. */
  readonly inlineRemove?: boolean;
  /** Setup: the segmented track, or the chips, are drawn only. The side controls and the top row stay live. */
  readonly dead?: boolean;
  /** Explore's add field is open: × is inside the chip, not a badge. */
  readonly crossInside?: boolean;
  /** Width kept free at the chip row's end (a tooltip covers it): the open chip is shown short of it. */
  readonly endClear?: number;
}

const NO_DOT: PageDot = { visible: false };
const noDot = () => NO_DOT;
const noLayout = () => {};

interface PillProps {
  readonly pill: PagePill;
  readonly active: boolean;
  readonly position: number;
  readonly count: number;
  readonly onSelect: (id: PageId) => void;
  readonly onLongPress?: (id: PageId) => void;
  readonly onLayout: (id: PageId, x: number, width: number) => void;
  readonly fade?: RowFade;
  /** Explore: an outlined chip, filled in ink when open. */
  readonly chip?: boolean;
  /** `chip`: the widest it may be; a longer name is cut. */
  readonly maxWidth?: number;
  /** Set on a removable chip: × while `removing`, and a VoiceOver action always. */
  readonly onRemove?: (id: PageId) => void;
  readonly removing?: boolean;
  /** × inside the chip; the chip also fades in and out and closes up. */
  readonly inline?: boolean;
  /** × inside the chip while it is removable. */
  readonly crossInside?: boolean;
  /** `inline`: how long after the row's change the chip comes in. */
  readonly delay?: number;
  /** How many chips before it never move. */
  readonly fixed: number;
  /** Set on a chip that can be dragged: one place earlier or later (VoiceOver). */
  readonly onMove?: (id: PageId, by: -1 | 1) => void;
  /** A chip that works in setup: lit there. */
  readonly lit: boolean;
  /** `gap`: held, so its place stays empty; `room`: another chip is; `held`: the copy under the finger. */
  readonly drag?: 'gap' | 'room' | 'held';
}

type RowFade = { scrollX: SharedValue<number>; viewport: SharedValue<number> };

/** World's per-item edge fade, on the UI thread: only an item the screen
 *  edge cuts fades, by its visible share, never to nothing (chip-row.ts).
 *  Write the item's layout x and width into `x` and `w`. */
function useEdgeFade(fade: RowFade | undefined) {
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  const fadeStyle = useAnimatedStyle(() => {
    if (!fade || w.value === 0) return { opacity: 1 };
    // Physical on-screen edges (layout x and the scroll offset are both
    // physical), so the fade needs no RTL case.
    return { opacity: chipOpacity(x.value - fade.scrollX.value, w.value, fade.viewport.value) };
  });
  return { x, w, fadeStyle };
}

/** One pill. Its own component, keyed by page id, so the page's dot hook is
 *  called in a stable place however the pages are reordered. */
const Pill: React.FC<PillProps> = ({
  pill,
  active,
  position,
  count,
  onSelect,
  onLongPress,
  onLayout,
  fade,
  chip = false,
  maxWidth,
  onRemove,
  removing = false,
  inline = false,
  delay = 0,
  crossInside = false,
  fixed,
  onMove,
  lit,
  drag,
}) => {
  const { t } = useTranslation();
  const motion = useMotionAllowed();
  const inlineX = (inline || crossInside) && !!onRemove;
  const held = drag === 'held';
  const tag = held ? 'held' : pageTag(pill.id, position);
  const useDot = pill.useDot ?? noDot;
  const dot = useDot();
  const label = dot.visible
    ? t('nav.pillNewA11y', { label: pill.a11yLabel ?? pill.label, index: position, count })
    : t('nav.pillA11y', { label: pill.a11yLabel ?? pill.label, index: position, count });
  const flag = pill.flagAlpha2 ? flagEmoji(pill.flagAlpha2) : (pill.emoji ?? '');
  const colors = useColors();
  const ink = chip ? (active ? colors.base : colors.ink) : active ? colors.ink : colors.ink3;
  const chipLook = chip
    ? [
        styles.chip,
        { maxWidth, borderColor: active ? colors.ink : held ? colors.ink2 : colors.line, backgroundColor: active ? colors.ink : held ? colors.line : 'transparent' },
      ]
    : styles.pill;

  const { x, w, fadeStyle } = useEdgeFade(fade);

  const visual = (
    <View style={[chipLook, inlineX && styles.chipWithX]} testID={`page-pill-${tag}-chip`}>
      {lit ? <GlowHere level="quiet" r={styles.chip.borderRadius} style={styles.chipGlow} name={`chip-${tag}`} /> : null}
      {removing && onMove ? (
        <View style={styles.grip} testID={`page-pill-${tag}-grip`}>
          <MaterialIcons name="drag-indicator" size={GRIP_SIZE} color={active ? ink : colors.ink3} />
        </View>
      ) : null}
      <View style={styles.pillInner}>
        {flag ? <Text style={styles.flag}>{flag}</Text> : null}
        {chip && pill.icon ? <MaterialIcons name={pill.icon} size={13} color={ink} /> : null}
        <View style={styles.name}>
          <Text
            numberOfLines={1}
            // Fixed 34pt tab, so it never grows with Dynamic Type.
            maxFontSizeMultiplier={1}
            style={
              chip
                ? [styles.chipLabel, { color: ink }]
                : [styles.label, styles.labelCentred, { color: ink, fontWeight: active ? '600' : '400' }]
            }
          >
            {pill.label}
          </Text>
          {/* An invisible 600 copy, 0pt tall, holds the bold width, so opening
              a tab never moves its neighbours. A chip keeps one weight. */}
          {chip ? null : (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1}
              style={[styles.label, styles.widthReserve]}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {pill.label}
            </Text>
          )}
        </View>
        {dot.visible ? (
          <View testID={`page-pill-${tag}-dot`} style={[styles.dot, { backgroundColor: colors.accentMark }]} />
        ) : null}
        {inlineX ? <MaterialIcons name="close" size={INLINE_X_SIZE} color={ink} /> : null}
      </View>
    </View>
  );

  const removeLabel = t('nav.arrange.removeA11y', { name: pill.a11yLabel ?? pill.label });
  const actions = [
    ...(onMove && position > fixed + 1 ? [{ name: 'earlier', label: t('nav.arrange.moveEarlier') }] : []),
    ...(onMove && position < count ? [{ name: 'later', label: t('nav.arrange.moveLater') }] : []),
    ...(onRemove ? [{ name: 'remove', label: removeLabel }] : []),
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    const { actionName } = e.nativeEvent;
    if (actionName === 'earlier') onMove?.(pill.id, -1);
    else if (actionName === 'later') onMove?.(pill.id, 1);
    else if (actionName === 'remove') onRemove?.(pill.id);
  };
  const showX = removing && !!onRemove && !inlineX;

  const onFrame = (e: LayoutChangeEvent) => {
    const l = e.nativeEvent.layout;
    x.value = l.x;
    w.value = l.width;
    onLayout(pill.id, l.x, l.width);
  };

  const frame = (
    <Animated.View
      style={[{ paddingVertical: PILL_FRAME_PAD }, fade ? fadeStyle : null]}
      onLayout={inline || onMove ? undefined : onFrame}
      testID={`page-pill-${tag}-frame`}
    >
      <View pointerEvents="none" {...GLYPH_HIDDEN}>
        {visual}
      </View>
      <Pressable
        onPress={() => onSelect(pill.id)}
        onLongPress={onLongPress ? () => onLongPress(pill.id) : undefined}
        delayLongPress={LONG_PRESS_MS}
        accessibilityRole={ROLES.pill}
        accessibilityState={{ selected: active }}
        accessibilityLabel={label}
        accessibilityActions={actions.length ? actions : undefined}
        onAccessibilityAction={actions.length ? onAction : undefined}
        testID={`page-pill-${tag}`}
        // The inline × has the chip's end to itself.
        style={inlineX ? [StyleSheet.absoluteFill, { end: INLINE_X_WIDTH }] : StyleSheet.absoluteFill}
      />
      {inlineX ? (
        <Pressable
          onPress={() => onRemove?.(pill.id)}
          accessibilityRole="button"
          accessibilityLabel={removeLabel}
          style={styles.inlineX}
          testID={`page-pill-${tag}-remove`}
        />
      ) : null}
      {showX ? (
        <Pressable
          onPress={() => onRemove?.(pill.id)}
          accessibilityRole="button"
          accessibilityLabel={removeLabel}
          hitSlop={8}
          // The held chip is drawn larger: its × comes down, clear of the scroller's edge.
          style={[styles.removeX, held && styles.removeXHeld, { backgroundColor: colors.ink }]}
          testID={`page-pill-${tag}-remove`}
        >
          <MaterialIcons name="close" size={12} color={colors.base} />
        </Pressable>
      ) : null}
    </Animated.View>
  );

  if (held || (!inline && !onMove)) return frame;
  // A wrapper of its own: the frame's animated style already drives opacity.
  return (
    <Animated.View
      entering={!inline ? undefined : delay > 0 ? appearIn().delay(delay) : appearIn()}
      exiting={inline ? appearOut() : undefined}
      layout={motion && (inline || drag === 'room') ? LinearTransition.duration(inline ? 150 : DRAG_MS) : undefined}
      onLayout={onFrame}
      style={drag === 'gap' ? styles.gap : undefined}
    >
      {frame}
    </Animated.View>
  );
};

/** News search, the `leading` of Explore's switch. */
export const SearchButton: React.FC<{ readonly onPress: () => void }> = ({ onPress }) => {
  const { t } = useTranslation();
  return <RingButton icon="search" onPress={onPress} label={t('world.search.placeholder')} testID="page-strip-search" />;
};

const PageStrip: React.FC<PageStripProps> = ({
  tabLabel,
  pages,
  activeId,
  onSelect,
  top,
  title,
  variant = 'scroll',
  leading,
  trailing,
  onLongPressPill,
  removing = false,
  removable,
  onRemovePill,
  onReorder,
  progress,
  fullWidth = false,
  mirrored = false,
  inlineRemove = false,
  dead = false,
  crossInside = false,
  endClear = 0,
}) => {
  const { t } = useTranslation();
  const colors = useColors();
  const segmented = variant === 'segmented';
  // The track's space: the row less its side controls, measured.
  const [trackSpace, setTrackSpace] = useState<number | null>(null);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const layouts = useRef<Partial<Record<string, ChipFrame>>>({});
  const activeRef = useRef(activeId);
  // The edge fade reads these on the UI thread.
  const scrollX = useSharedValue(0);
  const viewport = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
  });
  const content = useSharedValue(0);
  // The row's width on JS, for the chips' cap.
  const [rowWidth, setRowWidth] = useState(0);
  const ids = pages.map((p) => p.id);
  const shownIds = useRef<readonly PageId[]>(ids);
  const arriving = ids.filter((id) => !shownIds.current.includes(id));
  useEffect(() => {
    shownIds.current = ids;
  });
  // A selection or a drop scrolls just enough to show its chip, and never past the content
  // (revealOffset): no chip is stranded behind a blank band.
  const contentWidth = useRef(0);
  const show = useCallback(
    (l: ChipFrame, animated = true) => {
      const to = revealOffset(l.x, l.width, scrollX.value, viewport.value - endClear, contentWidth.current);
      if (to !== null) scrollRef.current?.scrollTo({ x: to, animated });
    },
    [scrollRef, scrollX, viewport, endClear],
  );
  const reveal = useCallback(
    (id: PageId, animated?: boolean) => {
      const l = layouts.current[id];
      if (l) show(l, animated);
    },
    [show],
  );
  const clearedRef = useRef(0);
  // The chips that never move, at the row's start.
  const fixed = pages[0]?.fixed ? 1 : 0;
  const chipDrag = useChipDrag({ ids, fixed, onLift: onLongPressPill, onReorder, onDrop: show, scrollRef, scrollX, viewport, content });
  const { frames, heldId } = chipDrag;
  // The chips' places in the drawn order, for the drag: again after every render, because removing the
  // last chip moves no other and so reports no layout.
  const drawnIds = useRef<readonly PageId[]>(ids);
  const syncFrames = useCallback(() => {
    const places = drawnIds.current.map((id) => layouts.current[id]);
    frames.set(places.every((p) => p !== undefined) ? places : []);
  }, [frames]);
  useLayoutEffect(() => {
    drawnIds.current = chipDrag.order;
    // A chip that left the row (Explore's other side) has no place in it: when it is back, its first layout counts.
    for (const id of Object.keys(layouts.current)) if (!drawnIds.current.includes(id as PageId)) delete layouts.current[id];
    syncFrames();
  });
  // Both rows fade a tab the scroller's edge cuts, so text tabs that do not fit
  // (Feed's three on an SE) read as a row that scrolls, not as a clipped word.
  // A tab fully in view never fades (chipOpacity).
  const fade = { scrollX, viewport };

  // A row that comes back after an empty one starts at its beginning, and no scroll event says so.
  const empty = !pages.length;
  useEffect(() => {
    if (empty) scrollX.value = 0;
  }, [empty, scrollX]);

  useEffect(() => {
    activeRef.current = activeId;
    reveal(activeId);
  }, [activeId, reveal]);
  const onPillLayout = useCallback(
    (id: PageId, x: number, width: number) => {
      const first = !layouts.current[id];
      layouts.current[id] = { x, width };
      syncFrames();
      // A chip drawn already open (another side, a tab setup adds) has no place when it opens. A frame later
      // the row has its new content width. Only setup's row slides: elsewhere the whole row is new.
      if ((first || inlineRemove) && id === activeRef.current) requestAnimationFrame(() => reveal(id, inlineRemove));
    },
    [inlineRemove, reveal, syncFrames],
  );

  const onMove = chipDrag.enabled
    ? (id: PageId, by: -1 | 1) => onReorder?.(moveItem(ids, ids.indexOf(id), ids.indexOf(id) + by))
    : undefined;
  const pillFor = (id: PageId, i: number, drag: PillProps['drag']) => {
    const p = pages.find((page) => page.id === id);
    if (!p) return null;
    return (
      <Pill
        key={id}
        pill={p}
        active={id === activeId}
        position={i + 1}
        count={pages.length}
        onSelect={onSelect}
        onLongPress={onLongPressPill}
        onLayout={drag === 'held' ? noLayout : onPillLayout}
        fade={drag === 'held' ? undefined : fade}
        chip={!segmented}
        lit={!segmented && !dead}
        maxWidth={rowWidth ? chipMaxWidth(rowWidth) : undefined}
        onRemove={onRemovePill && removable?.(id) ? onRemovePill : undefined}
        removing={removing}
        inline={inlineRemove}
        crossInside={crossInside}
        delay={arriving.indexOf(id) * ARRIVE_STEP_MS}
        onMove={i < fixed ? undefined : onMove}
        fixed={fixed}
        drag={drag}
      />
    );
  };
  const pills = chipDrag.order.map((id, i) => pillFor(id, i, !heldId ? undefined : id === heldId ? 'gap' : 'room'));

  if (variant === 'title') {
    return (
      <View style={styles.titleRow} pointerEvents="box-none" testID="page-strip">
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.chrome}
          accessibilityRole="header"
          style={[styles.heading, { color: colors.ink }]}
          testID="page-strip-title"
        >
          {title ?? tabLabel}
        </Text>
        {/* Drops under the heading when both do not fit on one line. */}
        {trailing ? <View style={styles.titleEnd}>{trailing}</View> : null}
      </View>
    );
  }

  if (!segmented) {
    /* The row's own padding (not the scroller's), so each pill's layout x is its place in the scrolled content. */
    const row = (
      <View
        style={[styles.pills, styles.chipGap, styles.rowPad, endClear ? { paddingEnd: ROW_START + endClear } : null]}
        accessibilityRole={ROLES.row}
        onLayout={(e) => content.set(e.nativeEvent.layout.width)}
        testID="page-strip-pills"
      >
        {pills}
        {heldId ? (
          <Animated.View pointerEvents="none" {...GLYPH_HIDDEN} style={[styles.held, chipDrag.heldStyle]}>
            {pillFor(heldId, ids.indexOf(heldId), 'held')}
          </Animated.View>
        ) : null}
      </View>
    );
    return (
      <View pointerEvents="box-none" testID="page-strip">
        {top}
        {/* No empty row: Publications with no tab starts its list right under the top row. */}
        {pills.length ? (
        <View
          style={[styles.pillRow, styles.fullBleed, top ? styles.underTop : null, trailing ? styles.pillRowEnd : null]}
          {...(dead ? ({ pointerEvents: 'none', ...GLYPH_HIDDEN } as const) : { pointerEvents: 'box-none' as const })}
          testID="page-strip-chips"
        >
          <Animated.ScrollView
            ref={scrollRef}
            style={trailing ? styles.pillScroll : undefined}
            horizontal
            showsHorizontalScrollIndicator={false}
            // One tap on a chip or its × with a keyboard up (setup).
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            scrollEventThrottle={16}
            // A held chip owns the finger; the row then scrolls only by itself, at its edges.
            scrollEnabled={!heldId}
            onLayout={(e) => {
              viewport.value = e.nativeEvent.layout.width;
              setRowWidth(e.nativeEvent.layout.width);
            }}
            onContentSizeChange={(w) => {
              contentWidth.current = w;
              // The room kept at the end is there now, or gone again.
              if (endClear || clearedRef.current) reveal(activeRef.current);
              clearedRef.current = endClear;
            }}
            testID="page-strip-scroll"
          >
            <NoTopEdgeBlur />
            <GestureDetector gesture={chipDrag.gesture}>{row}</GestureDetector>
          </Animated.ScrollView>
          {trailing}
        </View>
        ) : null}
      </View>
    );
  }

  // A lone side control is balanced by an empty slot (header-slots.ts), so
  // the track centres on the screen on every tab.
  const slots = headerSideSlots(Boolean(leading), Boolean(trailing));
  return (
    <View style={styles.row} pointerEvents="box-none" testID="page-strip">
      {slots.left ? <View style={styles.sideSlot}>{leading}</View> : null}
      <View
        style={styles.trackSpace}
        {...(dead ? ({ pointerEvents: 'none', ...GLYPH_HIDDEN } as const) : { pointerEvents: 'box-none' as const })}
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width) - 2 * TRACK_SIDE_GAP;
          setTrackSpace((prev) => (prev === w ? prev : w));
        }}
        testID="page-strip-track"
      >
        <SegmentedControl
          size="header"
          availableWidth={trackSpace}
          fullWidth={fullWidth}
          // Four pages with icons do not fit a phone: a full-width track shows names only.
          namesFirst={fullWidth}
          progress={progress}
          mirrored={mirrored}
          value={activeId}
          onChange={onSelect}
          accessibilityLabel={tabLabel}
          testID="page-pill"
          options={pages.map((p, i) => ({
            value: p.id,
            label: p.label,
            icon: p.icon,
            useDot: p.useDot ? () => (p.useDot ?? noDot)().visible : undefined,
            accessibilityLabelFor: (dot: boolean) =>
              t(dot ? 'nav.pillNewA11y' : 'nav.pillA11y', { label: p.label, index: i + 1, count: pages.length }),
          }))}
        />
      </View>
      {slots.right ? <View style={styles.sideSlot}>{trailing}</View> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  // A fixed row, exactly the segmented track's height.
  row: { flexDirection: 'row', alignItems: 'center', height: HEADER_ROW_HEIGHT },
  // World's chip row under the title row: a chip is 34pt plus its
  // 1pt edge each side, in a frame 5pt taller each side. The row is that
  // whole frame: a horizontal scroller clips anything taller (it cut the ✎).
  pillRow: { height: PILL_HEIGHT + 2 * CHIP_EDGE_PX + 2 * PILL_FRAME_PAD },
  // Explore's View original, held at the chip row's end while the chips scroll.
  pillRowEnd: { flexDirection: 'row', alignItems: 'center' },
  pillScroll: { flex: 1 },
  // A one-page tab's row: grows by a line when `trailing` wraps, and the header measures it.
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'space-between',
    minHeight: HEADER_ROW_HEIGHT,
  },
  // A one-page tab's heading: on the pages' side inset, set with its leading
  // (28/38, over the 1.35x floor), inside the fixed row.
  heading: {
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '700',
    marginStart: ROW_START - HEADER_SIDE_PAD,
    flexShrink: 1,
  },
  sideSlot: { width: SIDE_SLOT, height: HEADER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  titleEnd: { flexShrink: 1, marginHorizontal: ROW_START - HEADER_SIDE_PAD },
  fullBleed: { marginHorizontal: -HEADER_SIDE_PAD },
  // 10pt from the field or switch to the chips; the header keeps its height.
  underTop: { marginTop: HEADER_BOTTOM_PAD, marginBottom: -HEADER_BOTTOM_PAD },
  rowPad: { paddingHorizontal: ROW_START },
  trackSpace: { flex: 1, height: HEADER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', alignItems: 'center', gap: PILL_GAP },
  pill: { height: PILL_HEIGHT, paddingHorizontal: 12, justifyContent: 'center' },
  // Board .chip: 36pt with its 1pt edge (the row's frame budget), 14pt sides.
  chip: {
    height: PILL_HEIGHT + 2 * CHIP_EDGE_PX,
    paddingHorizontal: 14,
    borderRadius: (PILL_HEIGHT + 2 * CHIP_EDGE_PX) / 2,
    borderWidth: CHIP_EDGE_PX,
    justifyContent: 'center',
  },
  // Out to the chip's own border.
  chipGlow: { top: -CHIP_EDGE_PX, bottom: -CHIP_EDGE_PX, left: -CHIP_EDGE_PX, right: -CHIP_EDGE_PX },
  grip: { position: 'absolute', start: -2, top: (PILL_HEIGHT - GRIP_SIZE) / 2 },
  gap: { opacity: 0 },
  held: { position: 'absolute', top: 0, start: 0 },
  chipGap: { gap: CHIP_GAP },
  // Gives way first in a capped chip, so the name is cut and the glyphs are not.
  name: { flexShrink: 1 },
  chipLabel: { fontSize: 15, lineHeight: 21 },
  chipWithX: { paddingEnd: INLINE_X_WIDTH - INLINE_X_SIZE - 6 },
  // The frame's whole height (46pt), over the chip's end; the name stays clear.
  inlineX: { position: 'absolute', top: 0, bottom: 0, end: 0, width: INLINE_X_WIDTH },
  pillInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // Line heights >= 1.35x the size: Devanagari and Thai marks need the headroom.
  label: { fontSize: 17, lineHeight: 23 },
  labelCentred: { textAlign: 'center' },
  widthReserve: { fontWeight: '600', height: 0, opacity: 0, overflow: 'hidden' },
  flag: { fontSize: 13, lineHeight: 18 },
  dot: { width: 7, height: 7, borderRadius: 4, marginLeft: -2 },
  // The × badge on a chip's top end corner, inside the frame's 5pt pad.
  removeX: {
    position: 'absolute',
    top: 0,
    end: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeXHeld: { top: 2 },
});

export default PageStrip;
