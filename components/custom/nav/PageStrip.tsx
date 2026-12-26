// The tab header: the page names as text tabs (17pt; the open page ink 600,
// the others ink3), then the controls pinned outside the scroller.
//
//  - `title` (Stories, Settings: one page each): the tab's heading alone, no
//    track.
//  - `segmented` (For you, Library): the shared `SegmentedControl` at its
//    header size, centred in the MEASURED space the side slots leave (owner:
//    the original pills, restored). All names show when they fit, else the
//    selected one's; the fill rides the pager's `progress`.
//  - `scroll` (Explore): TWO rows. The top row carries the title (the open
//    page's), then search at the end; the pages sit below it as CHIPS (board
//    35-app-world: 15pt on a 1pt line edge, the open one filled in ink; a
//    country has its flag, a publication a newspaper glyph), never text tabs,
//    in one scrolling row that fades by distance from either screen edge, per
//    chip on the UI thread (no JS per scroll frame). A + chip ends the row
//    (the setup sheet). A long press shows × on every removable chip.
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
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { useMotionAllowed } from '@/lib/motion-gate';

import { CHIP_ROW_INSET, chipOpacity, revealOffset } from './chip-row';
import { headerSideSlots, SIDE_SLOT } from './header-slots';
import { RingButton } from './HelpButton';
import { useColors } from '@/lib/theme/tokens';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { pageTag, type PageId } from './page-registry';
import type { PageDot, PagePill } from './types';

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
/** The + chip's touch grows to 44pt across (it is 34pt). */
const ADD_HIT_SLOP = { left: 5, right: 5 };
const LONG_PRESS_MS = 400;
/** The inline ×'s touch width: the chip's end pad, the glyph and the gap before it. */
const INLINE_X_WIDTH = 36;
const INLINE_X_SIZE = 14;
/** The tab header's side padding (TabPages). World's row cancels it, so its
 *  scroller spans the screen and a pill fades out before the screen edge. */
export const HEADER_SIDE_PAD = 6;
/** The header, measured from the safe-area top: the track at +5, as tall as
 *  the track (46pt at 1.1x), and the header's bottom 5pt under it (+56). */
export const HEADER_TOP_PAD = 5;
const HEADER_ROW_HEIGHT = HEADER_TRACK_HEIGHT;
export const HEADER_BOTTOM_PAD = 5;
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
  /** World: the search button, at the top row's end. */
  readonly onSearch?: () => void;
  /** `scroll` only: the top row's title (the open page's). A node (Explore's
   *  sort menu) sits in the same slot and must style itself. */
  readonly title?: React.ReactNode;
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
  /** Segmented rows: a control at the row's end (the Feed's bell), balanced by an empty slot at the start. */
  readonly trailing?: React.ReactNode;
  /** A long press on a chip (Explore: remove mode on). */
  readonly onLongPressPill?: (id: PageId) => void;
  /** Explore: remove mode is on, so removable chips show ×. */
  readonly removing?: boolean;
  readonly removable?: (id: PageId) => boolean;
  readonly onRemovePill?: (id: PageId) => void;
  /** Explore: the + chip after the last chip (opens the setup sheet). */
  readonly onAdd?: () => void;
  /** Setup: every removable chip carries × after its name, always. */
  readonly inlineRemove?: boolean;
  /** Search and + are drawn only: not pressable, not read. */
  readonly picture?: boolean;
}

const NO_DOT: PageDot = { visible: false };
const noDot = () => NO_DOT;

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
  /** Set on a removable chip: × while `removing`, and a VoiceOver action always. */
  readonly onRemove?: (id: PageId) => void;
  readonly removing?: boolean;
  /** × inside the chip; the chip also fades in and out and closes up. */
  readonly inline?: boolean;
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

/** Explore's + chip: the last item of the row, opening the setup sheet, in
 *  the chips' look and EXACTLY their size and frame (so it centres with
 *  them); hitSlop makes its touch 44pt wide. */
const AddChip: React.FC<{ readonly onPress: () => void; readonly fade?: RowFade }> = ({ onPress, fade }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const { x, w, fadeStyle } = useEdgeFade(fade);
  return (
    <Animated.View
      style={[styles.addFrame, fade ? fadeStyle : null]}
      onLayout={(e) => {
        x.value = e.nativeEvent.layout.x;
        w.value = e.nativeEvent.layout.width;
      }}
    >
      <View pointerEvents="none" {...GLYPH_HIDDEN} style={[styles.addCircle, { borderColor: colors.line }]}>
        <MaterialIcons name="add" size={20} color={colors.ink} />
      </View>
      <Pressable
        onPress={onPress}
        hitSlop={ADD_HIT_SLOP}
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={t('explore.addPagesA11y')}
        testID="world-add-pages"
      />
    </Animated.View>
  );
};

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
  onRemove,
  removing = false,
  inline = false,
}) => {
  const { t } = useTranslation();
  const motion = useMotionAllowed();
  const inlineX = inline && !!onRemove;
  const tag = pageTag(pill.id, position);
  const useDot = pill.useDot ?? noDot;
  const dot = useDot();
  const label = dot.visible
    ? t('nav.pillNewA11y', { label: pill.a11yLabel ?? pill.label, index: position, count })
    : t('nav.pillA11y', { label: pill.a11yLabel ?? pill.label, index: position, count });
  const flag = pill.flagAlpha2 ? flagEmoji(pill.flagAlpha2) : '';
  const colors = useColors();
  const ink = chip ? (active ? colors.base : colors.ink) : active ? colors.ink : colors.ink3;
  const chipLook = chip
    ? [styles.chip, { borderColor: active ? colors.ink : colors.line, backgroundColor: active ? colors.ink : 'transparent' }]
    : styles.pill;

  const { x, w, fadeStyle } = useEdgeFade(fade);

  const visual = (
    <View style={[chipLook, inlineX && styles.chipWithX]} testID={`page-pill-${tag}-chip`}>
      <View style={styles.pillInner}>
        {flag ? <Text style={styles.flag}>{flag}</Text> : null}
        {chip && pill.icon ? <MaterialIcons name={pill.icon} size={13} color={ink} /> : null}
        <View>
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
  const actions = onRemove ? [{ name: 'remove', label: removeLabel }] : undefined;
  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'remove') onRemove?.(pill.id);
  };
  const showX = removing && !!onRemove;

  const onFrame = (e: LayoutChangeEvent) => {
    const l = e.nativeEvent.layout;
    x.value = l.x;
    w.value = l.width;
    onLayout(pill.id, l.x, l.width);
  };

  const frame = (
    <Animated.View
      style={[{ paddingVertical: PILL_FRAME_PAD }, fade ? fadeStyle : null]}
      onLayout={inline ? undefined : onFrame}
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
        accessibilityActions={actions}
        onAccessibilityAction={actions ? onAction : undefined}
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
          style={[styles.removeX, { backgroundColor: colors.ink }]}
          testID={`page-pill-${tag}-remove`}
        >
          <MaterialIcons name="close" size={12} color={colors.base} />
        </Pressable>
      ) : null}
    </Animated.View>
  );

  if (!inline) return frame;
  // A wrapper of its own: the frame's animated style already drives opacity.
  return (
    <Animated.View
      entering={appearIn()}
      exiting={appearOut()}
      layout={motion ? LinearTransition.duration(150) : undefined}
      onLayout={onFrame}
    >
      {frame}
    </Animated.View>
  );
};

/** World's search: the same ring as the ? beside it. */
const SearchButton: React.FC<{ readonly onPress: () => void }> = ({ onPress }) => {
  const { t } = useTranslation();
  return <RingButton icon="search" onPress={onPress} label={t('world.search.placeholder')} testID="page-strip-search" />;
};

const PageStrip: React.FC<PageStripProps> = ({
  tabLabel,
  pages,
  activeId,
  onSelect,
  onSearch,
  title,
  variant = 'scroll',
  leading,
  trailing,
  onLongPressPill,
  removing = false,
  removable,
  onRemovePill,
  onAdd,
  progress,
  fullWidth = false,
  mirrored = false,
  inlineRemove = false,
  picture = false,
}) => {
  const { t } = useTranslation();
  const colors = useColors();
  const segmented = variant === 'segmented';
  // The track's space: the row less its side controls, measured.
  const [trackSpace, setTrackSpace] = useState<number | null>(null);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const layouts = useRef<Partial<Record<string, { x: number; width: number }>>>({});
  const activeRef = useRef(activeId);
  // The edge fade reads these on the UI thread.
  const scrollX = useSharedValue(0);
  const viewport = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
  });
  // Both rows fade a tab the scroller's edge cuts, so text tabs that do not fit
  // (Feed's three on an SE) read as a row that scrolls, not as a clipped word.
  // A tab fully in view never fades (chipOpacity).
  const fade = { scrollX, viewport };

  // A selection scrolls just enough to show its chip, and never past the
  // content (revealOffset): no chip is stranded behind a blank band.
  const contentWidth = useRef(0);
  const reveal = useCallback(
    (id: PageId) => {
      const l = layouts.current[id];
      if (!l) return;
      const to = revealOffset(l.x, l.width, scrollX.value, viewport.value, contentWidth.current);
      if (to !== null) scrollRef.current?.scrollTo({ x: to, animated: true });
    },
    [scrollRef, scrollX, viewport],
  );
  useEffect(() => {
    activeRef.current = activeId;
    reveal(activeId);
  }, [activeId, reveal]);
  const onPillLayout = useCallback(
    (id: PageId, x: number, width: number) => {
      layouts.current[id] = { x, width };
      // Setup adds the open chip itself, so it has no layout when it opens. A frame later the row has
      // its new content width.
      if (inlineRemove && id === activeRef.current) requestAnimationFrame(() => reveal(id));
    },
    [inlineRemove, reveal],
  );

  const pills = pages.map((p, i) => (
    <Pill
      key={p.id}
      pill={p}
      active={p.id === activeId}
      position={i + 1}
      count={pages.length}
      onSelect={onSelect}
      onLongPress={onLongPressPill}
      onLayout={onPillLayout}
      fade={fade}
      chip={!segmented}
      onRemove={onRemovePill && removable?.(p.id) ? onRemovePill : undefined}
      removing={removing}
      inline={inlineRemove}
    />
  ));

  if (variant === 'title') {
    return (
      <View style={styles.row} pointerEvents="box-none" testID="page-strip">
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.chrome}
          accessibilityRole="header"
          style={[styles.heading, { color: colors.ink }]}
          testID="page-strip-title"
        >
          {title ?? tabLabel}
        </Text>
      </View>
    );
  }

  if (!segmented) {
    const drawn = picture ? ({ pointerEvents: 'none', ...GLYPH_HIDDEN } as const) : null;
    return (
      <View pointerEvents="box-none" testID="page-strip">
        {title || onSearch ? (
        <View style={styles.row} pointerEvents="box-none">
          {typeof title === 'string' && title ? (
            <Text
              numberOfLines={1}
              // The tracks' label style (15.5pt, chrome text-scale tier).
              maxFontSizeMultiplier={MAX_FONT_SCALE.chrome}
              accessibilityRole="header"
              style={[styles.title, { color: colors.ink }]}
              testID="page-strip-title"
            >
              {title}
            </Text>
          ) : title ? (
            <View style={styles.titleSlot}>{title}</View>
          ) : null}
          <View style={styles.spacer} />
          {onSearch ? (
            drawn ? <View {...drawn}><SearchButton onPress={onSearch} /></View> : <SearchButton onPress={onSearch} />
          ) : null}
        </View>
        ) : null}
        <View style={[styles.pillRow, styles.fullBleed]} pointerEvents="box-none">
          <Animated.ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            // One tap on a chip or its × with a keyboard up (setup).
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            scrollEventThrottle={16}
            onLayout={(e) => {
              viewport.value = e.nativeEvent.layout.width;
            }}
            onContentSizeChange={(w) => {
              contentWidth.current = w;
            }}
            testID="page-strip-scroll"
          >
            {/* The row's own padding (not the scroller's), so each pill's
                layout x is its place in the scrolled content. */}
            <View style={[styles.pills, styles.chipGap, styles.rowPad]} accessibilityRole={ROLES.row} testID="page-strip-pills">
              {pills}
              {onAdd ? (
                drawn ? <View {...drawn}><AddChip onPress={onAdd} fade={fade} /></View> : <AddChip onPress={onAdd} fade={fade} />
              ) : null}
            </View>
          </Animated.ScrollView>
        </View>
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
        pointerEvents="box-none"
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
  // The title starts on the pills' 16pt line.
  title: {
    fontSize: 15.5,
    lineHeight: 21,
    marginStart: ROW_START - HEADER_SIDE_PAD,
    marginEnd: 8,
    fontWeight: '700',
    flexShrink: 1,
  },
  titleSlot: { marginStart: ROW_START - HEADER_SIDE_PAD, marginEnd: 8, flexShrink: 1 },
  // A one-page tab's heading: on the pages' side inset, set with its leading
  // (28/38, over the 1.35x floor), inside the fixed row.
  heading: {
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '700',
    marginStart: ROW_START - HEADER_SIDE_PAD,
    flexShrink: 1,
  },
  spacer: { flex: 1 },
  sideSlot: { width: SIDE_SLOT, height: HEADER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  fullBleed: { marginHorizontal: -HEADER_SIDE_PAD },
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
  chipGap: { gap: 8 },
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
  // The pills' frame: 34 visible plus 5 above and below.
  addFrame: { paddingVertical: PILL_FRAME_PAD },
  // A chip's size: 34pt plus its 1pt edge.
  addCircle: {
    width: PILL_HEIGHT + 2 * CHIP_EDGE_PX,
    height: PILL_HEIGHT + 2 * CHIP_EDGE_PX,
    borderRadius: (PILL_HEIGHT + 2 * CHIP_EDGE_PX) / 2,
    borderWidth: CHIP_EDGE_PX,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
});

export default PageStrip;
