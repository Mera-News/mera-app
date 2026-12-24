// One choice chip: Keep articles for, Explore's sort, the Feed's View and the
// other small choices. A 34pt pill "24h ⌄" that grows into its own menu: the
// pill's shape, place and colour widen into the panel, the current value stays
// put and becomes its row, and the other options show above and below it. A pick
// marks its row and the panel shrinks back into the pill, now with the new value.
//
//  - The chip draws 34pt inside a 44pt frame given back by negative margins
//    (never hitSlop: QA measures a hitSlop target as its glyph box), a hidden
//    visual under a CHILDLESS labelled button (a glyph inside a button
//    surfaces on iOS as its own StaticText).
//  - The menu is an RN Modal with no animation of its own: only a native window
//    clears every parent and the tab bar and also shows over the follow sheets,
//    which are Modals themselves. It draws a copy of the pill exactly over the
//    chip, hides the chip, and all motion is that copy growing (`growMenu`).
//    It is NOT gluestack's Menu: its PopoverContent hard-codes `accessible`, so
//    VoiceOver would read every option as one element.
//  - The menu's content is laid out once, invisible, to be measured. It then
//    stays still in the window while the shape around it grows, so no text wraps
//    mid-way. Only near a screen edge, or after a pick, does the list slide as one
//    to bring the value onto the pill.
//  - Everything is placed in left-to-right points (`direction: 'ltr'`), because
//    measureInWindow and transforms are; the content inside reads in its own way.
//  - A pick reaches `onChange` when the panel is a pill again: a host that
//    unmounts the chip or rebuilds a list would cut the way back short.
//  - Lite and Reduce Motion: the open menu fades in and out in place.

import { Text } from '@/components/ui/text';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { useRestartHold } from '@/lib/app-restart';
import { hapticSelection } from '@/lib/haptics';
import { useIsFocusedSafe } from '@/lib/hooks/use-is-focused-safe';
import { EASE, MOTION } from '@/lib/motion';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { growMenu } from './menu-placement';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  I18nManager,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Extrapolation, interpolate, ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const PILL = 34;
const FRAME = 44;
/** The icon-only chip's ⌄. */
const ICON_CARET = 14;
const DISABLED_OPACITY = 0.4;
const ROW = 44;
/** Row label type; the pill's is 13, the title's 15.5. */
const ROW_TYPE = 15;
/** The menu's side padding and its tick column. */
const ROW_PAD = 14;
const TICK = 16;
const GAP = 4;
/** From the pill's own edge to its label (leading), and past its label or glyph (trailing, ⌄ included). */
const PILL_START = 13;
const PILL_END = 9;
const ICON_END = 4;
/** A pick whose host never takes it (a refused write, "Pick a date") stops showing after this. */
const PICK_HOLD_MS = 600;

const HIDDEN = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

const focusOn = (view: ViewInstance | null) => {
  const tag = findNodeHandle(view);
  if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
};

/** A titled group of rows under the main ones (the Feed's "Show"). */
export interface ChoiceSection {
  readonly title: string;
  readonly options: readonly string[];
  readonly value: string;
  readonly labelOf: (option: string) => string;
  readonly a11yLabelOf: (option: string) => string;
  readonly onChange: (option: string) => void;
  /** Rows: `${testID}-${option}`; note: `${testID}-note`. */
  readonly testID: string;
  /** Rows are inert and dimmed. */
  readonly disabled?: boolean;
  /** A muted line under the title. */
  readonly note?: string;
  /** A quieter number after a row's label ("30"), or undefined for none.
   *  Visual only: `a11yLabelOf` says it. */
  readonly countOf?: (option: string) => string | undefined;
}

export interface InlineChoiceChipProps<T extends string | number> {
  readonly options: readonly T[];
  readonly value: T;
  /** The pill's and the menu row's visible text ("24h"). */
  readonly labelOf: (option: T) => string;
  /** The spoken name ("Stories from the last 24 hours"). */
  readonly a11yLabelOf: (option: T) => string;
  readonly onChange: (next: T) => void;
  readonly disabled?: boolean;
  /** Chip: `${testID}-toggle`; menu: `${testID}-options`; rows: `${testID}-${option}`. */
  readonly testID: string;
  /** An option's glyph. Given, the chip shows ONLY the chosen option's glyph
   *  and the ⌄ (a GitHub-style view picker: the Feed's View chip), with a
   *  round glass fill while pressed or open, and each menu row leads with its
   *  glyph. */
  readonly iconOf?: (option: T) => keyof typeof MaterialIcons.glyphMap;
  /** A small muted title over the menu's rows ("View"). */
  readonly menuTitle?: string;
  /** Which chip edge stays put while the menu grows, and which side its rows
   *  align to: `trailing` (default; a chip at the row's end) or `leading`.
   *  Mirrored in RTL. */
  readonly menuAlign?: 'leading' | 'trailing';
  /** Groups of rows after the main ones, in the same panel. */
  readonly sections?: readonly ChoiceSection[];
  /** The role of every row (default `menuitem`; `radio` for a choice group). */
  readonly rowRole?: 'menuitem' | 'radio';
  /** An 8pt accent dot at the glyph's top-right; never changes the chip's width. */
  readonly marker?: boolean;
  /** Appended to the chip's spoken label only (not the rows'). */
  readonly a11ySuffix?: string;
  /** Told true when the menu opens, false when it closes or the chip unmounts. */
  readonly onOpenChange?: (open: boolean) => void;
  /** A labelled chip's glyph per option (any icon family or a View), drawn
   *  before the label in the pill and in each main row; hidden from screen
   *  readers. Unlike `iconOf`, the label stays. */
  readonly glyphOf?: (option: T) => React.ReactNode;
  /** An option's colour: the pill's label and edge for the chosen value, and
   *  each main row's label. Undefined keeps the default ink. */
  readonly inkOf?: (option: T) => string | undefined;
  /** `title`: no pill, the label in the header title's type (Explore's sort,
   *  owner: the sort lives in the page title). Default `pill`. */
  readonly look?: 'pill' | 'title';
  /** The menu is fully gone (iOS: the Modal's onDismiss), so a sheet may open
   *  now: iOS refuses to present over a Modal still leaving. */
  readonly onClosed?: () => void;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface OpenMenu {
  /** What the panel was placed from: the pill and the value as they were on open. A pick never moves an open panel. */
  readonly from: { readonly pill: Rect; readonly value: string };
  /** The pill in the window now: measured again before the menu shrinks into it. */
  readonly pill: Rect;
  readonly window: { readonly width: number; readonly height: number };
  readonly closing: boolean;
}

export default function InlineChoiceChip<T extends string | number>({
  options,
  value,
  labelOf,
  a11yLabelOf,
  onChange,
  disabled = false,
  testID,
  iconOf,
  menuTitle,
  menuAlign = 'trailing',
  sections,
  rowRole = 'menuitem',
  marker = false,
  a11ySuffix = '',
  onOpenChange,
  glyphOf,
  inkOf,
  look = 'pill',
  onClosed,
}: InlineChoiceChipProps<T>) {
  const colors = useColors();
  const still = !useMotionAllowed();
  const focused = useIsFocusedSafe();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const rtl = I18nManager.isRTL;
  const trailing = menuAlign === 'trailing';
  const fromLeft = trailing === rtl;
  const title = look === 'title';

  const chipRef = useRef<ViewInstance>(null);
  const toggleRef = useRef<ViewInstance>(null);
  const currentRowRef = useRef<ViewInstance>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [rowCenters, setRowCenters] = useState<Readonly<Record<string, number>>>({});
  const isOpen = menu !== null;
  const closing = menu?.closing ?? false;
  const p = useSharedValue(0);
  const scrollY = useSharedValue(0);

  // The pick shows at once, in the row and in the pill the menu shrinks into; the host hears it at the end.
  const [picked, setPicked] = useState<{ group: string; option: string | number } | null>(null);
  const pendingRef = useRef<(() => void) | null>(null);
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    setPicked(null);
  }
  const shown = picked?.group === testID ? (picked.option as T) : value;
  useEffect(() => {
    if (!picked || isOpen) return;
    const id = setTimeout(() => setPicked(null), PICK_HOLD_MS);
    return () => clearTimeout(id);
  }, [picked, isOpen]);
  const commit = useCallback(() => {
    const run = pendingRef.current;
    pendingRef.current = null;
    run?.();
  }, []);
  useEffect(() => commit, [commit]);

  const open = () => {
    chipRef.current?.measureInWindow((x, y, width, height) => {
      p.set(0);
      scrollY.set(0);
      setPicked(null);
      const at = { x, y, width, height };
      setMenu({
        from: { pill: at, value: String(value) },
        pill: at,
        window: { width: window.width, height: window.height },
        closing: false,
      });
    });
  };
  const close = () => setMenu((m) => m && { ...m, closing: true });
  const finish = useCallback(() => {
    commit();
    // Not every close runs the way back; left at 1 it would keep the chip hidden.
    p.set(0);
    setMenu(null);
    setSize(null);
    setRowCenters({});
  }, [commit, p]);
  // A menu over a screen that is gone, or over a chip that has moved, has no way back to its button.
  const stale = menu !== null && (!focused || menu.window.width !== window.width || menu.window.height !== window.height);
  useEffect(() => {
    if (stale) finish();
  }, [stale, finish]);

  useRestartHold(isOpen, 'overlay:sheet', 'auto');
  useEffect(() => {
    if (!isOpen || !onOpenChange) return;
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [isOpen, onOpenChange]);
  // In a ref so a caller's re-render (an inline arrow) never runs the cleanup while the menu is open.
  const onGoneRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    onGoneRef.current = () => {
      if (focused) focusOn(toggleRef.current);
      onClosed?.();
    };
  }, [onClosed, focused]);
  useEffect(() => {
    if (!isOpen || Platform.OS === 'ios') return;
    return () => onGoneRef.current?.();
  }, [isOpen]);

  // Geometry. The menu reaches `outset` past the pill, so the value keeps its place and gains the row's padding.
  const pillInset = trailing ? (iconOf ? ICON_END + ICON_CARET : PILL_END + TICK + GAP) : title ? 0 : PILL_START;
  const outset = (trailing ? ROW_PAD + TICK + GAP : ROW_PAD) - pillInset;
  const pill = menu?.pill ?? { x: 0, y: 0, width: 0, height: 0 };
  const placedRow = menu ? rowCenters[menu.from.value] : undefined;
  const ready = menu !== null && size !== null && placedRow !== undefined;
  const place = ready
    ? growMenu({ pill: menu.from.pill, menu: size, rowCenter: placedRow, fromLeft, outset, window, insets })
    : { ...pill, scroll: 0 };
  const pillCenter = pill.y + pill.height / 2;
  // From the open menu to the pill: how far the list slides to bring the value there. Zero while the menu has room.
  const slideX = (fromLeft ? pill.x - outset : pill.x + pill.width + outset - place.width) - place.x;
  const slideY = pillCenter - place.y - (rowCenters[String(shown)] ?? 0);
  const labelScale = (title ? 15.5 : 13) / (ROW_TYPE * Math.min(window.fontScale, MAX_FONT_SCALE.content));
  const maxWidth = window.width - insets.left - insets.right - 16;

  const startScroll = ready ? place.scroll : 0;
  const focusCurrentRow = useCallback(() => focusOn(currentRowRef.current), []);
  useLayoutEffect(() => {
    if (!isOpen) return;
    if (closing) {
      if (!ready) return finish();
      // Where the chip is now, and as wide as the new value makes it.
      chipRef.current?.measureInWindow((x, y, width, height) => {
        if (width > 0) setMenu((m) => m && { ...m, pill: { x, y, width, height } });
      });
    } else if (ready && startScroll > 0) {
      scrollY.set(startScroll);
      scrollRef.current?.scrollTo({ y: startScroll, animated: false });
    }
    if (!ready) return;
    const { open: inMs, close: outMs, reduce } = MOTION.sheet;
    p.set(
      withTiming(
        closing ? 0 : 1,
        // The gate is `still`: what is left to run there is a fade, which stays.
        { duration: still ? reduce : closing ? outMs : inMs, easing: EASE.across, reduceMotion: ReduceMotion?.Never },
        (done) => {
          'worklet';
          if (!done) return;
          if (closing) runOnJS(finish)();
          else runOnJS(focusCurrentRow)();
        },
      ),
    );
    // Only these three start or turn the motion; the geometry is read where it is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, closing, ready]);

  // While closing, a tap on the button opens it again; any other touch closes.
  const onOutside = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    const onPill =
      pageX >= pill.x && pageX <= pill.x + pill.width && Math.abs(pageY - pillCenter) <= FRAME / 2;
    if (closing && onPill) setMenu((m) => m && { ...m, closing: false });
    else close();
  };

  // By the motion and not by a render: the chip and its copy must swap in one frame, or the pill blinks.
  const chipStyle = useAnimatedStyle(() => ({ opacity: !still && p.get() > 0 ? 0 : 1 }));
  const shapeStyle = useAnimatedStyle(() => {
    const g = still ? 1 : p.get();
    return {
      opacity: still ? p.get() : 1,
      width: pill.width + (place.width - pill.width) * g,
      height: pill.height + (place.height - pill.height) * g,
      transform: [{ translateX: pill.x + (place.x - pill.x) * g }, { translateY: pill.y + (place.y - pill.y) * g }],
    };
  });
  // Undoes the shape's move, so the list stands still in the window but for its own slide.
  const contentStyle = useAnimatedStyle(() => {
    const back = still ? 0 : 1 - p.get();
    return {
      transform: [
        { translateX: (place.x - pill.x + slideX) * back },
        { translateY: (place.y - pill.y + slideY + scrollY.get()) * back },
      ],
    };
  });
  const labelStyle = useAnimatedStyle(() => ({ transform: [{ scale: still ? 1 : labelScale + (1 - labelScale) * p.get() }] }));
  const fadeStyle = useAnimatedStyle(() => ({ opacity: still ? 1 : interpolate(p.get(), [0.15, 0.85], [0, 1], Extrapolation.CLAMP) }));
  const panelStyle = useAnimatedStyle(() => ({ opacity: still ? 1 : interpolate(p.get(), [0, 0.4], [0, 1], Extrapolation.CLAMP) }));
  const pillStyle = useAnimatedStyle(() => ({ opacity: still ? 0 : interpolate(p.get(), [0.4, 0.8], [1, 0], Extrapolation.CLAMP) }));
  const caretStyle = useAnimatedStyle(() => ({
    opacity: still ? 0 : interpolate(p.get(), [0, 0.4], [1, 0], Extrapolation.CLAMP),
    // Beside the value, wherever the slide has it.
    transform: [{ translateY: (pill.y - place.y - slideY - scrollY.get()) * p.get() }],
  }));

  const row = (
    group: string,
    option: string | number,
    current: string | number,
    label: string,
    a11y: string,
    onPick: () => void,
    extra: {
      disabled?: boolean;
      icon?: keyof typeof MaterialIcons.glyphMap;
      count?: string;
      glyph?: React.ReactNode;
      ink?: string;
    } = {},
  ) => {
    const main = group === testID;
    const checked = option === (picked?.group === group ? picked.option : current);
    // The pill's value, on the pill while the menu is one. Everything else fades.
    const travels = main && checked;
    const text = (
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        style={[
          styles.rowLabel,
          trailing ? styles.textEnd : null,
          { color: extra.ink ?? colors.ink, fontWeight: checked ? (title ? '700' : '600') : '400' },
        ]}
      >
        {label}
      </Text>
    );
    const count = extra.count ? (
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        style={[styles.rowLabel, styles.rowCount, { color: colors.muted }]}
        testID={`${group}-${option}-count`}
      >
        {extra.count}
      </Text>
    ) : null;
    return (
      <Pressable
        key={String(option)}
        ref={travels ? currentRowRef : undefined}
        onLayout={
          main
            ? ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
                const center = layout.y + layout.height / 2;
                setRowCenters((r) => (r[String(option)] === center ? r : { ...r, [String(option)]: center }));
              }
            : undefined
        }
        onPress={() => {
          if (!checked) {
            void hapticSelection();
            setPicked({ group, option });
            pendingRef.current = option === current ? null : onPick;
          }
          close();
        }}
        disabled={extra.disabled}
        accessibilityRole={rowRole}
        accessibilityLabel={a11y}
        accessibilityState={{ checked, disabled: extra.disabled ?? false }}
        testID={`${group}-${option}`}
        style={[styles.row, extra.disabled ? styles.disabled : null]}
      >
        <Animated.View
          style={[styles.value, trailing ? styles.valueEnd : null, travels ? null : fadeStyle]}
          {...HIDDEN}
        >
          {extra.icon ? <MaterialIcons name={extra.icon} size={20} color={travels ? colors.ink : colors.ink2} /> : null}
          {extra.glyph}
          {trailing ? count : null}
          <Animated.View
            style={[
              styles.valueText,
              { transformOrigin: fromLeft ? 'left center' : 'right center' },
              // An icon chip shows no label, only its glyph.
              travels ? (iconOf ? fadeStyle : labelStyle) : null,
            ]}
          >
            {text}
          </Animated.View>
          {trailing ? null : count}
        </Animated.View>
        <Animated.View style={[styles.tick, fadeStyle]} {...HIDDEN}>
          {checked ? <MaterialIcons name="check" size={TICK} color={colors.accentMark} /> : null}
        </Animated.View>
      </Pressable>
    );
  };
  const heading = (text: string) => (
    <Animated.View style={fadeStyle}>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        style={[styles.menuTitle, trailing ? styles.textEnd : null, { color: colors.muted }]}
        accessibilityRole="header"
      >
        {text}
      </Text>
    </Animated.View>
  );
  const chipInk = inkOf?.(shown);
  const caretSize = iconOf ? ICON_CARET : title ? 20 : TICK;
  const caretEnd = iconOf ? ICON_END : title ? 0 : PILL_END;
  const [pressed, setPressed] = useState(false);

  return (
    <View style={[styles.frame, disabled ? styles.disabled : null]} testID={`${testID}-frame`}>
      {/* Hidden once the menu's own copy of the pill is over it. */}
      <View ref={chipRef} collapsable={false} pointerEvents="none" {...HIDDEN}>
        <Animated.View
          style={[
            iconOf
              ? [
                  styles.iconPill,
                  // Surface fill only while pressed.
                  pressed ? { backgroundColor: colors.surface, borderColor: colors.line } : null,
                ]
              : title
                ? styles.titlePill
                : [styles.pill, { backgroundColor: colors.surface, borderColor: chipInk ?? colors.line }],
            chipStyle,
          ]}
        >
          {iconOf ? (
            <MaterialIcons name={iconOf(shown)} size={20} color={colors.ink} />
          ) : (
            <>
              {glyphOf?.(shown)}
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1}
                style={[
                  title ? styles.titleLabel : styles.label,
                  { color: chipInk ?? colors.ink, fontWeight: title ? '700' : '600' },
                ]}
              >
                {labelOf(shown)}
              </Text>
            </>
          )}
          <MaterialIcons name="expand-more" size={caretSize} color={colors.muted} />
        </Animated.View>
      </View>
      {marker ? (
        <View
          pointerEvents="none"
          style={[styles.marker, { backgroundColor: colors.accentMark }]}
          testID={`${testID}-marker`}
          {...HIDDEN}
        />
      ) : null}
      <Pressable
        ref={toggleRef}
        onPress={open}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        disabled={disabled}
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={a11yLabelOf(shown) + a11ySuffix}
        accessibilityState={{ expanded: isOpen, disabled }}
        testID={`${testID}-toggle`}
      />

      <Modal visible={isOpen} transparent animationType="none" onRequestClose={close} onDismiss={() => onGoneRef.current?.()}>
        <View style={styles.layer}>
          {/* Undimmed. On touch down, so the start of a scroll closes it too. */}
          <Pressable style={StyleSheet.absoluteFill} onPressIn={onOutside} accessible={false} testID={`${testID}-outside`} />
          {menu ? (
            <Animated.View
              pointerEvents={ready && !closing ? 'auto' : 'none'}
              {...(ready ? null : HIDDEN)}
              accessibilityRole="menu"
              accessibilityViewIsModal
              onAccessibilityEscape={close}
              testID={`${testID}-options`}
              // Until it is measured: as large as it may get, and invisible.
              style={[styles.shape, ready ? shapeStyle : { width: maxWidth, height: window.height, opacity: 0 }]}
            >
              <Animated.View
                style={[styles.panel, { backgroundColor: colors.modalBase, borderColor: colors.line }, panelStyle]}
              />
              {iconOf || title ? null : (
                <Animated.View
                  style={[styles.fill, { backgroundColor: colors.surface, borderColor: chipInk ?? colors.line }, pillStyle]}
                />
              )}
              <View style={styles.clip}>
                <Animated.View
                  style={[
                    { width: ready ? place.width : maxWidth, height: ready ? place.height : window.height, direction: rtl ? 'rtl' : 'ltr' },
                    contentStyle,
                  ]}
                >
                  <ScrollView
                    ref={scrollRef}
                    bounces={false}
                    scrollEnabled={ready && size.height > place.height}
                    onScroll={(e) => scrollY.set(e.nativeEvent.contentOffset.y)}
                    scrollEventThrottle={16}
                    contentContainerStyle={styles.scroll}
                  >
                    <View
                      style={[styles.content, { maxWidth, minWidth: ready ? place.width : pill.width + outset }]}
                      onLayout={({ nativeEvent: { layout } }) =>
                        setSize((s) =>
                          s && s.width === layout.width && s.height === layout.height
                            ? s
                            : { width: layout.width, height: layout.height },
                        )
                      }
                      testID={`${testID}-content`}
                    >
                      {menuTitle ? heading(menuTitle) : null}
                      {options.map((o) =>
                        row(testID, o, value, labelOf(o), a11yLabelOf(o), () => onChange(o), {
                          icon: iconOf?.(o),
                          glyph: glyphOf?.(o),
                          ink: inkOf?.(o),
                        }),
                      )}
                      {sections?.map((sec) => (
                        <View key={sec.testID}>
                          {heading(sec.title)}
                          {sec.note ? (
                            <Animated.View style={fadeStyle}>
                              <Text
                                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                                style={[styles.note, trailing ? styles.textEnd : null, { color: colors.muted }]}
                                testID={`${sec.testID}-note`}
                              >
                                {sec.note}
                              </Text>
                            </Animated.View>
                          ) : null}
                          {sec.options.map((o) =>
                            row(sec.testID, o, sec.value, sec.labelOf(o), sec.a11yLabelOf(o), () => sec.onChange(o), {
                              disabled: sec.disabled,
                              count: sec.countOf?.(o),
                            }),
                          )}
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </Animated.View>
              </View>
              <Animated.View
                pointerEvents="none"
                style={[
                  { position: 'absolute', top: (PILL - caretSize) / 2 },
                  rtl ? { left: caretEnd } : { right: caretEnd },
                  caretStyle,
                ]}
                {...HIDDEN}
              >
                <MaterialIcons name="expand-more" size={caretSize} color={colors.muted} />
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: FRAME, marginVertical: -(FRAME - PILL) / 2, justifyContent: 'center' },
  disabled: { opacity: DISABLED_OPACITY },
  // Board .wchip: 13pt in a fixed 34pt pill; 18 leading so no script clips.
  label: { fontSize: 13, lineHeight: 18 },
  pill: {
    height: PILL,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingLeft: 12,
    paddingRight: 8,
  },
  // PageStrip's title type (15.5/21, bold), on the row with no edge.
  titleLabel: { fontSize: 15.5, lineHeight: 21, flexShrink: 1 },
  titlePill: { height: PILL, flexDirection: 'row', alignItems: 'center', gap: 2 },
  layer: { flex: 1, direction: 'ltr' },
  shape: { position: 'absolute', top: 0, left: 0 },
  fill: { ...StyleSheet.absoluteFill, borderRadius: PILL / 2, borderWidth: 1 },
  // The material brings no shadow of its own (BottomSheet adds one too).
  panel: {
    ...StyleSheet.absoluteFill,
    borderRadius: PILL / 2,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  clip: { ...StyleSheet.absoluteFill, borderRadius: PILL / 2, overflow: 'hidden' },
  scroll: { alignItems: 'flex-start' },
  content: { paddingVertical: 4 },
  row: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: ROW_PAD, paddingVertical: 6, gap: GAP },
  // Grows to the row, so the tick column lines up; shrinks, so a long label wraps.
  value: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: GAP },
  // Reversed: packed at the tick's side with an icon next to it, where the icon chip has its own.
  valueEnd: { flexDirection: 'row-reverse' },
  valueText: { flexShrink: 1 },
  textEnd: { textAlign: 'right' },
  tick: { width: TICK, alignItems: 'center' },
  // The icon-only chip: a round 34pt glyph + ⌄, the glass only while pressed
  // or open; the 44pt frame around it is the target. 44pt wide in all
  // (1 + 5 + 20 + 14 + 3 + 1): it fills the header's 44pt side slot, and its
  // glyphs do not scale with text size.
  iconPill: {
    height: PILL,
    minWidth: PILL,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 5,
    paddingRight: 3,
  },
  menuTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    paddingHorizontal: ROW_PAD,
    paddingTop: 8,
    paddingBottom: 4,
  },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: ROW_PAD, paddingBottom: 4 },
  // Over the glyph's top-right inside the 44pt chip; absolute, so no width.
  marker: {
    position: 'absolute',
    top: 8,
    left: 22,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  rowLabel: { fontSize: ROW_TYPE, lineHeight: 21 },
  rowCount: { fontVariant: ['tabular-nums'] },
});
