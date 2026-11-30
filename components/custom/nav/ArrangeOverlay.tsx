// Arrange World's pages in place (the only tab that arranges): a long press on
// a page name turns the strip into an overlay over the dimmed page, with the
// pressed page already lifted (light haptic). Each page is a glass pill with
// a grip and a slow glowing outline; drag one, let go.
// ✕ cancels, ✓ saves. Each country has an ×, and an add field finds more.
//
// DRAFT-ONLY: nothing is written before ✓ (arrange-model.ts). ✕ and Android
// Back discard every reorder, removal and addition.
//
// Accessibility: the overlay is modal to VoiceOver; each pill is one element
// with "Move earlier" / "Move later" (and "Remove" on a country) actions; the ×
// is also its own button for touch. ✓ announces "Order saved".
//
// The glow is the pill's own rounded border changing COLOUR only (constant
// width, no extra outline view), so nothing reflows while it breathes; under
// Reduce Motion and Lite mode it holds a static orange border. Not a Modal: the overlay belongs to this tab and must
// leave the tab bar where it is.

import ExploreSearchBar from '@/components/custom/explore/ExploreSearchBar';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { hapticLight } from '@/lib/haptics';
import { tint } from '@/lib/algorithms/tint';
import { useColors, useThemeMode, type ThemeColors, type ThemeMode } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  BackHandler,
  I18nManager,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addCountry,
  dropIndexFor,
  filterAddable,
  initialArrange,
  removePage,
  reorder,
  slotToIndex,
  toDraft,
  type ArrangeState,
  type PillRect,
} from './arrange-model';
import { setArrangeOpen } from './current-surface';
import { alpha2OfPage, type PageId } from './page-registry';
import { flagEmoji } from './PageStrip';
import type { ArrangeConfig, PagePill } from './types';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useRestartHold } from '@/lib/app-restart';
import { appearExiting, useAppearEntering } from '@/components/ui/appear/presets';

const GLOW_PERIOD_MS = 1600;
/** Constant: the glow animates colour only, never width. */
const PILL_BORDER_WIDTH = 1.5;

/** The overlay's theme colours, by part (layout stays in `styles`). */
function inks(c: ThemeColors, mode: ThemeMode) {
  return {
    // The light board dims far less than a sheet's scrim.
    dim: { backgroundColor: mode === 'light' ? tint('#000', 0.28) : c.scrim },
    panel: { backgroundColor: c.modalBase, borderBottomColor: c.line },
    roundCancel: { backgroundColor: c.glass, borderColor: c.trackBorder },
    roundSave: { backgroundColor: c.accent, borderColor: c.accent },
    results: { backgroundColor: c.modalBase, borderColor: c.line },
    resultRow: { borderTopColor: c.line },
    hint: { backgroundColor: c.modalBase, borderColor: tint(c.accent, 0.5) },
  } as const;
}
/** A drag starts after this much travel, so a tap never moves a pill. */
const DRAG_SLOP = 4;
const MAX_RESULTS = 6;
const GLYPH_HIDDEN = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

interface ArrangeOverlayProps {
  readonly tabLabel: string;
  readonly pages: readonly PagePill[];
  readonly arrange: ArrangeConfig;
  /** The page whose long press opened the overlay: drawn lifted until its
   *  first drop. The SAME touch cannot carry over from the strip (RNGH cannot
   *  adopt a touch that began on another view); the next one drags at once. */
  readonly initialLiftedId?: PageId | null;
  readonly onClose: () => void;
}

interface ChipProps {
  readonly id: PageId;
  readonly label: string;
  readonly flag: string;
  readonly icon?: PagePill['icon'];
  readonly index: number;
  readonly count: number;
  readonly removable: boolean;
  /** Drawn lifted at rest (the page that opened the overlay). */
  readonly held: boolean;
  readonly glow: SharedValue<number>;
  readonly onLayout: (id: PageId, rect: PillRect) => void;
  readonly onDrop: (from: number, dx: number, dy: number) => void;
  readonly onMove: (from: number, to: number) => void;
  readonly onRemove: (id: PageId) => void;
}

const ArrangeChip: React.FC<ChipProps> = ({
  id,
  label,
  flag,
  icon,
  index,
  count,
  removable,
  held,
  glow,
  onLayout,
  onDrop,
  onMove,
  onRemove,
}) => {
  const { t } = useTranslation();
  const colors = useColors();
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const lifted = useSharedValue(0);

  const lift = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(DRAG_SLOP)
        .onStart(() => {
          lifted.value = 1;
          runOnJS(hapticLight)();
        })
        .onUpdate((e) => {
          tx.value = e.translationX;
          ty.value = e.translationY;
        })
        .onEnd((e) => {
          runOnJS(onDrop)(index, e.translationX, e.translationY);
        })
        .onFinalize(() => {
          lifted.value = 0;
          tx.value = 0;
          ty.value = 0;
        }),
    [index, onDrop, lifted, tx, ty],
  );

  // The lift moves and scales the whole chip (a transform, so nothing
  // reflows).
  // The page that opened the overlay sits lifted too, until its first drop:
  // with the glow held still (Reduce Motion, Lite) every border is orange,
  // so the lift is what tells it apart.
  const frameStyle = useAnimatedStyle(() => {
    const up = held ? 1 : lifted.value;
    return {
      zIndex: up ? 10 : 0,
      transform: [{ translateX: tx.value }, { translateY: ty.value - 3 * up }, { scale: 1 + 0.06 * up }],
    };
  }, [held]);
  // The glow is the pill's OWN rounded border, colour only: a constant
  // width, so the row never reflows while it breathes.
  const ringStyle = useAnimatedStyle(
    () => ({
      borderColor: held
        ? colors.accent
        : lifted.value
          ? colors.helpRing
          : interpolateColor(glow.value, [0, 1], [colors.trackBorder, colors.accent]),
    }),
    [held, colors],
  );

  const actions = [
    ...(index > 0 ? [{ name: 'earlier', label: t('nav.arrange.moveEarlier') }] : []),
    ...(index < count - 1 ? [{ name: 'later', label: t('nav.arrange.moveLater') }] : []),
    ...(removable ? [{ name: 'remove', label: t('nav.arrange.removeA11y', { name: label }) }] : []),
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'earlier') onMove(index, index - 1);
    else if (e.nativeEvent.actionName === 'later') onMove(index, index + 1);
    else if (e.nativeEvent.actionName === 'remove') onRemove(id);
  };

  return (
    <Animated.View
      style={frameStyle}
      onLayout={(e) => onLayout(id, e.nativeEvent.layout)}
      testID={`arrange-chip-${id}-frame`}
    >
      <GestureDetector gesture={lift}>
        <View
          style={[styles.chipFrame, held ? styles.heldShadow : null]}
          accessible
          accessibilityLabel={t('nav.pillA11y', { label, index: index + 1, count })}
          accessibilityActions={actions}
          onAccessibilityAction={onAction}
          testID={`arrange-chip-${id}`}
        >
          <View style={{ borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
            <Animated.View
              style={[styles.chip, held ? { backgroundColor: colors.surfaceRaised } : null, ringStyle]}
              testID={`arrange-chip-${id}-pill`}
            >
              <MaterialIcons name="drag-indicator" size={16} color={colors.ink3} {...GLYPH_HIDDEN} />
              {icon ? <MaterialIcons name={icon} size={14} color={colors.ink} {...GLYPH_HIDDEN} /> : null}
              {flag ? <Text style={styles.flag}>{flag}</Text> : null}
              <Text size="sm" scaleTier="chrome" numberOfLines={1} className="text-ink">
                {label}
              </Text>
              {removable ? <View style={styles.xSpacer} /> : null}
            </Animated.View>
          </View>
        </View>
      </GestureDetector>
      {removable ? (
        // A 44pt frame drawn over the chip's end; its own button for touch.
        <View style={styles.xFrame} testID={`arrange-remove-${id}-frame`}>
          <View style={[styles.xCircle, { backgroundColor: colors.surfaceRaised }]} pointerEvents="none" {...GLYPH_HIDDEN}>
            <MaterialIcons name="close" size={14} color={colors.ink} />
          </View>
          <Pressable
            onPress={() => onRemove(id)}
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={t('nav.arrange.removeA11y', { name: label })}
            testID={`arrange-remove-${id}`}
          />
        </View>
      ) : null}
    </Animated.View>
  );
};

const ArrangeOverlay: React.FC<ArrangeOverlayProps> = ({ tabLabel, pages, arrange, initialLiftedId, onClose }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const mode = useThemeMode();
  const ink = useMemo(() => inks(colors, mode), [colors, mode]);
  const insets = useSafeAreaInsets();
  const rtl = I18nManager.isRTL;
  const still = !useMotionAllowed();
  const entering = useAppearEntering({ rise: 0 });
  // Mounted only while open: an update reload cannot rebuild the draft.
  useRestartHold(true, 'world-arrange', 'auto');

  const [state, setState] = useState<ArrangeState>(() => initialArrange(pages.map((p) => p.id)));
  const [query, setQuery] = useState('');
  const [lastRemoved, setLastRemoved] = useState<PageId | null>(null);
  const [heldId, setHeldId] = useState<PageId | null>(initialLiftedId ?? null);
  const rects = useRef<Partial<Record<string, PillRect>>>({});

  // Labels for pages in the draft, existing or added in it.
  const labelOf = useMemo(() => {
    const m = new Map<string, { label: string; flag: string; icon: PagePill['icon'] }>();
    for (const p of pages) {
      m.set(p.id, { label: p.label, flag: p.flagAlpha2 ? flagEmoji(p.flagAlpha2) : '', icon: p.icon });
    }
    for (const c of state.added) {
      m.set(`country:${c.alpha2.toUpperCase()}`, { label: c.name, flag: flagEmoji(c.alpha2), icon: undefined });
    }
    return m;
  }, [pages, state.added]);

  useEffect(() => {
    setArrangeOpen(true);
    void hapticLight();
    return () => setArrangeOpen(false);
    // Open once per overlay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  // One clock for every chip's glow; under Reduce Motion or Lite mode it
  // holds still at the full accent (a static orange border).
  const glow = useSharedValue(1);
  useEffect(() => {
    if (still) {
      cancelAnimation(glow);
      glow.value = 1;
      return;
    }
    glow.value = 0;
    glow.value = withRepeat(withTiming(1, { duration: GLOW_PERIOD_MS / 2 }), -1, true);
    return () => cancelAnimation(glow);
  }, [still, glow]);

  const onChipLayout = useCallback((id: PageId, rect: PillRect) => {
    rects.current[id] = rect;
  }, []);

  const onMove = useCallback((from: number, to: number) => {
    setState((s) => (to < 0 || to >= s.order.length ? s : reorder(s, from, to)));
  }, []);

  const onDrop = useCallback(
    (from: number, dx: number, dy: number) => {
      setHeldId(null);
      setState((s) => {
        const r = rects.current[s.order[from]];
        if (!r) return s;
        const slot = dropIndexFor(
          s.order.map((id) => rects.current[id]),
          r.x + r.width / 2 + dx,
          r.y + r.height / 2 + dy,
          rtl,
        );
        return reorder(s, from, slotToIndex(from, slot));
      });
    },
    [rtl],
  );

  const onRemove = useCallback((id: PageId) => {
    setState((s) => removePage(s, id));
    setLastRemoved(id);
  }, []);

  const save = useCallback(async () => {
    await arrange.onSave(toDraft(state));
    AccessibilityInfo.announceForAccessibility(t('nav.arrange.saved'));
    onClose();
  }, [arrange, state, onClose, t]);

  const results = query.trim() ? filterAddable(arrange.search(query.trim()), state).slice(0, MAX_RESULTS) : [];
  const footnoteId =
    lastRemoved ?? state.order.find((id) => arrange.footnoteFor(id) !== null) ?? null;
  const footnote = footnoteId ? arrange.footnoteFor(footnoteId) : null;

  return (
    <Animated.View
      entering={entering}
      exiting={appearExiting}
      style={[StyleSheet.absoluteFill, styles.layer]}
      accessibilityViewIsModal
      testID="arrange-overlay"
    >
      <View style={[styles.dim, ink.dim]} pointerEvents="auto" {...GLYPH_HIDDEN} testID="arrange-dim" />
      <View style={[styles.panel, ink.panel, { paddingTop: insets.top + 8 }]}>
        <View style={styles.chips} testID="arrange-chips">
          {state.order.map((id, i) => {
            const meta = labelOf.get(id) ?? { label: id, flag: '', icon: undefined };
            return (
              <ArrangeChip
                key={id}
                id={id}
                label={meta.label}
                flag={meta.flag || (alpha2OfPage(id) ? flagEmoji(alpha2OfPage(id)!) : '')}
                icon={meta.icon}
                index={i}
                count={state.order.length}
                removable={arrange.removable(id)}
                held={id === heldId}
                glow={glow}
                onLayout={onChipLayout}
                onDrop={onDrop}
                onMove={onMove}
                onRemove={onRemove}
              />
            );
          })}
        </View>

        {/* The add field sits left of ✕ and ✓ in one 44pt row. */}
        <View style={styles.actions}>
          <ExploreSearchBar
            query={query}
            onChangeQuery={setQuery}
            placeholder={t('nav.arrange.addPlaceholder')}
            autoCapitalize="words"
            testID="arrange-add-field"
          />
          <View style={styles.roundFrame}>
            <View style={[styles.round, ink.roundCancel]} pointerEvents="none" {...GLYPH_HIDDEN}>
              <MaterialIcons name="close" size={20} color={colors.ink} />
            </View>
            <Pressable
              onPress={onClose}
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel={t('common.cancel')}
              testID="arrange-cancel"
            />
          </View>
          <View style={styles.roundFrame}>
            <View style={[styles.round, ink.roundSave]} pointerEvents="none" {...GLYPH_HIDDEN}>
              <MaterialIcons name="check" size={20} color={colors.onAccent} />
            </View>
            <Pressable
              onPress={() => void save()}
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel={t('common.save')}
              testID="arrange-save"
            />
          </View>
        </View>
      </View>

      {query.trim() ? (
        <View style={[styles.results, ink.results]} testID="arrange-results">
          {results.length === 0 ? (
            <Text size="sm" className="text-ink" style={styles.noMatch} testID="arrange-no-match">
              {t('nav.arrange.noMatch', { query: query.trim() })}
            </Text>
          ) : (
            results.map((c) => (
              <View key={c.alpha2} style={[styles.resultRow, ink.resultRow]}>
                <View style={styles.resultVisual} pointerEvents="none" {...GLYPH_HIDDEN}>
                  <Text style={styles.flag}>{flagEmoji(c.alpha2)}</Text>
                  <Text size="md" className="text-ink" style={{ flex: 1 }} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text size="sm" bold style={{ color: colors.accentText }}>
                    {t('nav.arrange.add')}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setState((s) => addCountry(s, c));
                    setQuery('');
                  }}
                  style={StyleSheet.absoluteFill}
                  accessibilityRole="button"
                  accessibilityLabel={t('nav.arrange.addA11y', { name: c.name })}
                  testID={`arrange-add-${c.alpha2.toUpperCase()}`}
                />
              </View>
            ))
          )}
        </View>
      ) : null}

      <View style={[styles.hint, ink.hint]} pointerEvents="none">
        <Text size="sm" className="text-ink" testID="arrange-hint">
          {footnote ?? t('nav.arrange.hint', { tab: tabLabel })}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  dim: StyleSheet.absoluteFill,
  // Above the tab header (zIndex 10).
  layer: { zIndex: 20 },
  panel: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipFrame: { minHeight: 44, justifyContent: 'center', borderRadius: 999 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 999,
    borderWidth: PILL_BORDER_WIDTH,
  },
  flag: { fontSize: 13, lineHeight: 18 },
  xSpacer: { width: 18 },
  xFrame: { position: 'absolute', right: -8, top: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  xCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heldShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0.55,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 10 },
  },
  roundFrame: { width: 44, height: 44 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  results: {
    marginHorizontal: 14,
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  resultRow: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  resultVisual: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  noMatch: { padding: 14 },
  hint: {
    marginHorizontal: 14,
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
});

export default ArrangeOverlay;
