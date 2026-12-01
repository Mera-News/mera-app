// The tab header: the page names as text tabs (17pt; the open page ink 600,
// the others ink3), then the controls pinned outside the scroller.
//
//  - `segmented` (Feed, Library, You): one BUTTON GROUP between the side
//    slots (owner): a rounded track, the open segment filled in ink, every
//    segment as wide as the widest label so short names get the same box. They centre when they all fit the MEASURED space; when they do
//    not, the row scrolls sideways and the open tab is scrolled into view.
//  - `scroll` (World): TWO rows. The top row carries the tab's title, the
//    title chip (World's time window), then search at the end; the
//    pages sit below it as COUNTRY CHIPS (board 35-app-world: 15pt on a 1pt
//    line edge, the open one filled in ink), never text tabs, in one
//    scrolling row that fades by distance from either screen edge, per chip
//    on the UI thread (no JS per scroll frame).
//  - No ? in the header (owner): it crowded the row's controls.
//  - New content is a 7pt dot, never a count.
//  - Tabs draw 34pt tall in a 44pt frame (padding given back by the row's
//    negative margin, never hitSlop: the scroller clips touches).
//  - VoiceOver: iOS maps `tab` to no trait, so a tab is a button in a tabbar
//    container and its label carries "2 of 5"; Android gets real tab roles.

import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { HEADER_TRACK_HEIGHT } from '@/components/ui/segmented-control';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import Animated, {
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { CHIP_ROW_INSET, chipOpacity, revealOffset } from './chip-row';
import { headerSideSlots, SIDE_SLOT } from './header-slots';
import { RingButton } from './HelpButton';
import { useColors } from '@/lib/theme/tokens';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import type { PageId } from './page-registry';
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
/** Button group: a segment's side padding around the widest label, its height, and the track's inset. */
const SEG_PAD_X = 16;
const SEG_HEIGHT = 30;
const GROUP_INSET = 2;
/** A chip's 1pt edge, drawn outside its own box. */
const CHIP_EDGE_PX = 1;
/** The edit circle's touch grows to 44pt across (it is 34pt). */
const EDIT_HIT_SLOP = { left: 5, right: 5 };
const LONG_PRESS_MS = 400;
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
  /** `scroll` only: the top row's title (the tab's name) and the control
   *  right after it (World's time window). */
  readonly title?: string;
  readonly titleChip?: React.ReactNode;
  /** Default `scroll`. */
  readonly variant?: 'segmented' | 'scroll';
  /** Drawn in a 44pt frame at the row's start (the Feed's status icon). */
  readonly leading?: React.ReactNode;
  /** A long press on a pill (World: opens Arrange with that page lifted). */
  readonly onLongPressPill?: (id: PageId) => void;
  /** World: the edit button after the last pill (opens Arrange). Absent while
   *  Arrange is open, which has its own ✓. */
  readonly onEdit?: () => void;
}

const NO_DOT: PageDot = { visible: false };
const noDot = () => NO_DOT;

interface PillProps {
  readonly pill: PagePill;
  readonly active: boolean;
  readonly position: number;
  readonly count: number;
  readonly tabLabel: string;
  readonly onSelect: (id: PageId) => void;
  readonly onLongPress?: (id: PageId) => void;
  readonly onLayout: (id: PageId, x: number, width: number) => void;
  readonly fade?: RowFade;
  /** World: an outlined chip, filled in ink when open. */
  readonly chip?: boolean;
  /** Button group: every segment's width (the widest label plus padding); undefined until measured. */
  readonly segWidth?: number;
  /** Button group: reports the label's bold width, so the group can size every segment alike. */
  readonly onLabelWidth?: (id: PageId, width: number) => void;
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

/** World's edit button: the last item of the row, opening Arrange, in the
 *  country chips' glass and EXACTLY their size and frame (so it centres with
 *  them); hitSlop makes its touch 44pt wide. */
const EditButton: React.FC<{ readonly onPress: () => void; readonly label: string; readonly fade?: RowFade }> = ({
  onPress,
  label,
  fade,
}) => {
  const colors = useColors();
  const { x, w, fadeStyle } = useEdgeFade(fade);
  return (
    <Animated.View
      style={[styles.editFrame, fade ? fadeStyle : null]}
      onLayout={(e) => {
        x.value = e.nativeEvent.layout.x;
        w.value = e.nativeEvent.layout.width;
      }}
    >
      <View pointerEvents="none" {...GLYPH_HIDDEN}>
        <View style={{ borderRadius: 999, overflow: 'hidden', borderWidth: CHIP_EDGE_PX, borderColor: colors.line, backgroundColor: colors.surface }}>
          <View style={[styles.editCircle, { borderColor: colors.trackBorder }]}>
            <MaterialIcons name="edit" size={17} color={colors.ink} />
          </View>
        </View>
      </View>
      <Pressable
        onPress={onPress}
        hitSlop={EDIT_HIT_SLOP}
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID="world-edit-pages"
      />
    </Animated.View>
  );
};

/** A button-group segment's width: the widest label plus its side padding, but never more than an
 *  equal share of the track (`track` 0 until measured: no cap). Undefined until a label is measured. */
export function segmentWidth(widest: number, track: number, count: number): number | undefined {
  if (widest <= 0 || count <= 0) return undefined;
  const want = widest + 2 * SEG_PAD_X;
  if (track <= 0) return want;
  return Math.min(want, Math.floor((track - 2 * (GROUP_INSET + 1)) / count));
}

/** One pill. Its own component, keyed by page id, so the page's dot hook is
 *  called in a stable place however the pages are reordered. */
const Pill: React.FC<PillProps> = ({
  pill,
  active,
  position,
  count,
  tabLabel,
  onSelect,
  onLongPress,
  onLayout,
  fade,
  chip = false,
  segWidth,
  onLabelWidth,
}) => {
  const { t } = useTranslation();
  const useDot = pill.useDot ?? noDot;
  const dot = useDot();
  const label = dot.visible
    ? t('nav.pillNewA11y', { label: pill.label, index: position, count })
    : t('nav.pillA11y', { label: pill.label, index: position, count });
  const flag = pill.flagAlpha2 ? flagEmoji(pill.flagAlpha2) : '';
  const colors = useColors();
  const ink = active ? colors.base : chip ? colors.ink : colors.ink2;
  const chipLook = chip
    ? [styles.chip, { borderColor: active ? colors.ink : colors.line, backgroundColor: active ? colors.ink : 'transparent' }]
    : [styles.segment, { backgroundColor: active ? colors.ink : 'transparent' }, segWidth ? { width: segWidth, paddingHorizontal: 6 } : null];

  const { x, w, fadeStyle } = useEdgeFade(fade);

  const visual = (
    <View style={chipLook} testID={`page-pill-${pill.id}-chip`}>
      <View style={[styles.pillInner, chip ? null : styles.fitInner]}>
        {flag ? <Text style={styles.flag}>{flag}</Text> : null}
        <View style={chip ? null : styles.fitLabel}>
          <Text
            numberOfLines={1}
            // Fixed 34pt tab, so it never grows with Dynamic Type.
            maxFontSizeMultiplier={1}
            style={
              chip
                ? [styles.chipLabel, { color: ink }]
                : [styles.label, styles.labelCentred, { color: ink, fontWeight: active ? '600' : '400' }]
            }
            adjustsFontSizeToFit={!chip}
            minimumFontScale={0.7}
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
              onLayout={onLabelWidth ? (e) => onLabelWidth(pill.id, e.nativeEvent.layout.width) : undefined}
              testID={`page-pill-${pill.id}-width`}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {pill.label}
            </Text>
          )}
        </View>
        {dot.visible ? (
          <View testID={`page-pill-${pill.id}-dot`} style={[styles.dot, { backgroundColor: colors.accentMark }]} />
        ) : null}
      </View>
    </View>
  );

  const actions = onLongPress ? [{ name: 'rearrange', label: t('nav.rearrangeA11y', { tab: tabLabel }) }] : undefined;
  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'rearrange') onLongPress?.(pill.id);
  };

  return (
    <Animated.View
      style={[{ paddingVertical: PILL_FRAME_PAD }, fade ? fadeStyle : null]}
      onLayout={(e) => {
        const l = e.nativeEvent.layout;
        x.value = l.x;
        w.value = l.width;
        onLayout(pill.id, l.x, l.width);
      }}
      testID={`page-pill-${pill.id}-frame`}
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
        testID={`page-pill-${pill.id}`}
        style={StyleSheet.absoluteFill}
      />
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
  titleChip,
  variant = 'scroll',
  leading,
  onLongPressPill,
  onEdit,
}) => {
  const { t } = useTranslation();
  const colors = useColors();
  const segmented = variant === 'segmented';
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const layouts = useRef<Partial<Record<string, { x: number; width: number }>>>({});
  const onPillLayout = useCallback((id: PageId, x: number, width: number) => {
    layouts.current[id] = { x, width };
  }, []);
  // Button group: the widest label sets every segment's width.
  const labelWidths = useRef<Partial<Record<string, number>>>({});
  const [widest, setWidest] = useState(0);
  const [trackWidth, setTrackWidth] = useState(0);
  const onLabelWidth = useCallback((id: PageId, width: number) => {
    labelWidths.current[id] = width;
    const next = Math.ceil(Math.max(...Object.values(labelWidths.current).map((w) => w ?? 0)));
    setWidest((prev) => (prev === next ? prev : next));
  }, []);
  // Equal segments that never pass the screen: the widest label plus padding, capped at an equal share
  // of the row (a label that still does not fit shrinks its font, adjustsFontSizeToFit).
  const segWidth = segmentWidth(widest, trackWidth, pages.length);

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
  useEffect(() => {
    const l = layouts.current[activeId];
    if (!l) return;
    const to = revealOffset(l.x, l.width, scrollX.value, viewport.value, contentWidth.current);
    if (to !== null) scrollRef.current?.scrollTo({ x: to, animated: true });
  }, [activeId, scrollRef, scrollX, viewport]);

  const pills = pages.map((p, i) => (
    <Pill
      key={p.id}
      pill={p}
      active={p.id === activeId}
      position={i + 1}
      count={pages.length}
      tabLabel={tabLabel}
      onSelect={onSelect}
      onLongPress={onLongPressPill}
      onLayout={onPillLayout}
      fade={fade}
      chip={!segmented}
      segWidth={segmented ? segWidth : undefined}
      onLabelWidth={segmented ? onLabelWidth : undefined}
    />
  ));

  if (!segmented) {
    return (
      <View pointerEvents="box-none" testID="page-strip">
        <View style={styles.row} pointerEvents="box-none">
          {title ? (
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
          ) : null}
          {titleChip}
          <View style={styles.spacer} />
          {onSearch ? <SearchButton onPress={onSearch} /> : null}
        </View>
        <View style={[styles.pillRow, styles.fullBleed]} pointerEvents="box-none">
          <Animated.ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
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
              {onEdit ? (
                <EditButton onPress={onEdit} label={t('nav.rearrangeA11y', { tab: tabLabel })} fade={fade} />
              ) : null}
            </View>
          </Animated.ScrollView>
        </View>
      </View>
    );
  }

  // A lone side control is balanced by an empty slot (header-slots.ts), so
  // the tabs centre on the screen on every tab.
  const slots = headerSideSlots(Boolean(leading), false);
  return (
    <View style={styles.row} pointerEvents="box-none" testID="page-strip">
      {slots.left ? <View style={styles.sideSlot}>{leading}</View> : null}
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onLayout={(e) => {
          viewport.value = e.nativeEvent.layout.width;
          setTrackWidth(e.nativeEvent.layout.width);
        }}
        onContentSizeChange={(w) => {
          contentWidth.current = w;
        }}
        style={styles.tabScroll}
        // flexGrow + centre: tabs that all fit sit in the middle of the space.
        contentContainerStyle={styles.tabScrollContent}
        testID="page-strip-track"
      >
        <View
          style={[styles.group, { borderColor: colors.line, backgroundColor: colors.surface }]}
          accessibilityRole={ROLES.row}
          accessibilityLabel={tabLabel}
          testID="page-strip-pills"
        >
          {pills}
        </View>
      </Animated.ScrollView>
      {slots.right ? <View style={styles.sideSlot} /> : null}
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
  spacer: { flex: 1 },
  sideSlot: { width: SIDE_SLOT, height: HEADER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  fullBleed: { marginHorizontal: -HEADER_SIDE_PAD },
  rowPad: { paddingHorizontal: ROW_START },
  tabScroll: { flex: 1, height: HEADER_ROW_HEIGHT, marginHorizontal: TRACK_SIDE_GAP },
  tabScrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  pills: { flexDirection: 'row', alignItems: 'center', gap: PILL_GAP },
  // The button group: a rounded track with a 1pt edge; segments sit flush inside it.
  group: { flexDirection: 'row', alignItems: 'center', padding: GROUP_INSET, borderWidth: 1, borderRadius: (SEG_HEIGHT + 2 * GROUP_INSET + 2) / 2 },
  segment: { height: SEG_HEIGHT, paddingHorizontal: SEG_PAD_X, borderRadius: SEG_HEIGHT / 2, justifyContent: 'center', alignItems: 'center' },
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
  pillInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // A segment's label shrinks inside a capped width instead of running past it.
  fitInner: { maxWidth: '100%' },
  fitLabel: { flexShrink: 1 },
  // Line heights >= 1.35x the size: Devanagari and Thai marks need the headroom.
  label: { fontSize: 17, lineHeight: 23 },
  labelCentred: { textAlign: 'center' },
  widthReserve: { fontWeight: '600', height: 0, opacity: 0, overflow: 'hidden' },
  flag: { fontSize: 13, lineHeight: 18 },
  dot: { width: 7, height: 7, borderRadius: 4, marginLeft: -2 },
  // The pills' frame: 34 visible plus 5 above and below.
  editFrame: { paddingVertical: PILL_FRAME_PAD },
  // The chip's own box, so with its edge it is the chip's size.
  editCircle: {
    width: PILL_HEIGHT,
    height: PILL_HEIGHT,
    borderRadius: PILL_HEIGHT / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default PageStrip;
