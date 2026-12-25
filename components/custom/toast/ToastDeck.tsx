import { ToastFrontProvider } from '@/components/ui/toast';
import { tint, useColors, useThemeMode } from '@/lib/theme/tokens';
import { close as closeToast, rearm, useToastQueue, type ToastEntry } from '@/lib/toast/toast-queue';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { EASE_SETTLE, FADE_OUT, TOAST_MOTION, dragOffset, swipeDismisses } from './deck-motion';
import { appearIn } from '@/components/ui/appear/presets';
import { APPEAR } from '@/components/ui/appear/tokens';
import { markExited, takeExited } from './exited-cards';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { usePathname } from 'expo-router';
import { useCurrentSurfaceStore } from '@/components/custom/nav/current-surface';

/**
 * THE TOAST DECK — the single host for every in-app notification, and the
 * app's ONLY toast mechanism. It is one stack at the TOP of the screen. There
 * is no bottom deck and no placement option: every `show()` joins this stack
 * behind the card already showing.
 *
 * It replaces gluestack's `ToastList`, which laid toasts out as a plain flex
 * column: a second toast rendered BELOW the first, a third below that, 4pt
 * apart, with no cap. Two confirmations on the Profile screen covered the page
 * title, the usage counter and the Manage button. Each card also armed its own
 * `setTimeout` at enqueue time, so a burst did not drain one at a time — it
 * piled up and then cleared together.
 *
 * Here the cards are a DECK: the front card is fully readable, the waiting ones
 * peek out below it as narrower, darker strips. The footprint is one card height
 * plus at most 18pt of strips, no matter how many are queued. Cards arrive and leave
 * with plain fades (`deck-motion.ts`); only the swipe is hand-written.
 *
 * Order is FIFO (owner call): the OLDEST card holds the front slot, later
 * arrivals wait behind it in arrival order and promote forward as each leaves.
 * `lib/toast/toast-queue.ts` owns the ordering, the timers and the persistent
 * lane; this file owns nothing but paint and gesture.
 */

/** Cards painted at once. The rest stay queued and render nothing. */
const VISIBLE_DEPTH = 3;

/**
 * How much of each card behind the front one shows, in points, by depth (States
 * board: the first strip hangs 12pt below the card, the second 8pt below that).
 * A buried card is drawn as ONLY this strip, hanging below the card in front
 * of it; nothing of it lies over the front card's box.
 *
 * That is load-bearing, not tidiness. A buried card used to be a full-size,
 * 55%-opaque panel sitting mostly UNDER the front card, and on device it
 * painted OVER it despite rendering first and carrying a lower zIndex: the
 * front's text measured 244 -> 160 brightness the moment a second toast queued.
 * Geometry that cannot overlap does not depend on paint order at all.
 */
const PEEK_PT = [0, 12, 8];
/** Where depth d's strip starts below the front card's bottom edge. */
const STRIP_TOP = [0, 0, PEEK_PT[1]];
/** Each strip is inset this much a side from the front card: it reads as a deck. */
const STRIP_INSET = [0, 14, 28];
/** The strip's own body: 28 tall with a 16 bottom radius, of which only the
 *  bottom `PEEK_PT[d]` shows (an outer clip), so the curve is the board's. */
const STRIP_BODY = 28;
const STRIP_RADIUS = 16;
/** Opaque strips, each a step darker than the card (the board's #1B1A1E and
 *  #18171A under a #1F1E22 card), so content never shows through them. Light
 *  steps are fainter: the dark steps on white read as a heavy mid-grey. */
const STRIP_SHADE = { dark: [0, 0.13, 0.23], light: [0, 0.03, 0.06] };

interface SlotProps {
    entry: ToastEntry;
    /** 0 is the front card. */
    depth: number;
    /** The front card's measured box, which every buried card hangs below. */
    frontSize?: { width: number; height: number };
    onFrontSize: (size: { width: number; height: number }) => void;
    /** True while the card is being unmounted; it plays its exit and nothing else. */
    leaving?: boolean;
}

function ToastSlot({ entry, depth, frontSize, onFrontSize, leaving = false }: SlotProps) {
    // TWO DIFFERENT QUESTIONS, and collapsing them into one flag painted a grey
    // placeholder over every dismissal: a card on its way out still sits in the
    // top slot and must still render ITSELF while it leaves, but it is no longer
    // the card being read.
    const isTop = depth === 0;
    const isFront = isTop && !leaving;
    // Also re-renders the cards on a theme change, so `entry.render` repaints.
    const c = useColors();
    const mode = useThemeMode();
    // Opacity is only the leave and the swipe-dismiss fade; the arrival is the slot's `entering`.
    const opacity = useSharedValue(1);
    const dragY = useSharedValue(0);
    const prevDepth = useRef<number | undefined>(undefined);
    const mountedFront = useRef(depth === 0).current;

    useEffect(() => {
        const prev = prevDepth.current;
        prevDepth.current = depth;
        if (prev === depth) return;

        // An exit clone is a fresh mount of a card the user was already looking at: it starts
        // where that card was and only fades out.
        if (leaving) {
            opacity.value = withTiming(0, FADE_OUT);
            return;
        }

        // Rising out of its strip. The deck held it back through the leave in front of it, so
        // its own full time starts now (owner rule).
        if (prev !== undefined && prev !== 0 && depth === 0 && entry.duration !== null) {
            rearm(entry.id, entry.duration);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a depth change only
    }, [depth, leaving]);

    const pan = Gesture.Pan()
        .withTestId(`toast-pan-${entry.id}`)
        // A non-dismissible card (a status only its owner ends) never swipes.
        .enabled(isFront && entry.dismissible)
        // 10pt before the pan claims the gesture. This threshold is the ONLY
        // reason `showUndoToast`'s Undo button still works: a tap never travels
        // far enough to activate, so it reaches the Pressable inside the card.
        .activeOffsetY([-10, 10])
        // Leave horizontal gestures (navigation's edge swipe) alone.
        .failOffsetX([-20, 20])
        .onUpdate((event) => {
            // Follows the finger up; a pull down barely moves, so it never feels stuck.
            dragY.value = dragOffset(event.translationY);
        })
        .onEnd((event) => {
            if (swipeDismisses(event.translationY, event.velocityY)) {
                runOnJS(markExited)(entry.id);
                const done = (finished?: boolean) => {
                    'worklet';
                    if (finished) runOnJS(closeToast)(entry.id);
                };
                opacity.value = withTiming(0, FADE_OUT, done);
                return;
            }
            // Ease-out with no overshoot (Motion board): a spring bounced past the rest point.
            dragY.value = withTiming(0, { duration: TOAST_MOTION.snapBack.ms, easing: EASE_SETTLE });
        });

    const animatedStyle = useAnimatedStyle(() => ({
        opacity: opacity.value,
        transform: [{ translateY: dragY.value }],
    }));

    const d = Math.min(depth, VISIBLE_DEPTH - 1);

    return (
        <Animated.View
            // FULL WIDTH and absolutely positioned, the card centred inside it
            // (MeraToast carries its own fixed width). An absolutely positioned
            // child is NOT centred by a parent's `alignItems`, so the transform
            // has to live out here.
            testID={leaving ? 'toast-slot-leaving' : `toast-slot-${depth}`}
            style={[
                {
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0,
                    alignItems: 'center',
                    // STACKING IS EXPLICIT, never left to sibling order. Front
                    // highest; a leaving clone above all, since it must cover the
                    // card waiting behind it.
                    zIndex: leaving ? VISIBLE_DEPTH + 1 : VISIBLE_DEPTH - depth,
                },
                animatedStyle,
            ]}
            // Box-none so the full-width slot never swallows a tap aimed at the
            // screen beside the card.
            pointerEvents="box-none"
        >
            {/* The arrival fade sits on its own wrapper: the slot's animated style owns its
                opacity, and a layout animation on the same view would fight it. A leaving
                clone is already on screen: it only fades out. */}
            <Animated.View testID="toast-slot-enter" entering={leaving ? undefined : appearIn()}>
            <GestureDetector gesture={pan}>
                <View
                    testID={isFront ? 'toast-card' : undefined}
                    pointerEvents={isFront ? 'auto' : 'none'}
                    onLayout={
                        isFront
                            ? (event) => {
                                  const { width, height } = event.nativeEvent.layout;
                                  onFrontSize({ width, height });
                              }
                            : undefined
                    }
                >
                    {/* A BURIED CARD IS DRAWN AS A BARE STRIP, not as its own
                        content: the peek of real content showed the bottom
                        half-line of its text reading out from under the front
                        card. A plain surface also means `NotifiedToast` never
                        mounts until it is the card being read. */}
                    {isTop ? (
                        // `value={isFront}` matters on the exit clone: false
                        // stops `MeraToast` announcing the message a second
                        // time and stops `NotifiedToast` restarting its flight,
                        // while this slot's own opacity carries the leave.
                        <ToastFrontProvider value={isFront}>
                            {/* A card rising out of its strip fades its content in; one that
                                mounted at the front rides the slot's own entering. */}
                            <Animated.View entering={mountedFront ? undefined : appearIn()}>
                                {entry.render({ id: entry.id })}
                            </Animated.View>
                        </ToastFrontProvider>
                    ) : frontSize ? (
                        <View
                            testID="toast-buried-panel"
                            style={{
                                marginTop: frontSize.height + STRIP_TOP[d],
                                width: Math.max(0, frontSize.width - 2 * STRIP_INSET[d]),
                                height: PEEK_PT[d],
                                overflow: 'hidden',
                            }}
                        >
                            <View
                                testID="toast-strip-body"
                                style={{
                                    marginTop: PEEK_PT[d] - STRIP_BODY,
                                    height: STRIP_BODY,
                                    borderBottomLeftRadius: STRIP_RADIUS,
                                    borderBottomRightRadius: STRIP_RADIUS,
                                    overflow: 'hidden',
                                    backgroundColor: c.panel,
                                    borderWidth: 1,
                                    borderTopWidth: 0,
                                    borderColor: mode === 'light' ? tint(c.ink, 0.06) : c.line,
                                }}
                            >
                                <View
                                    testID="toast-strip-shade"
                                    style={{
                                        ...StyleSheet.absoluteFill,
                                        backgroundColor: `rgba(0,0,0,${STRIP_SHADE[mode][d]})`,
                                    }}
                                />
                            </View>
                        </View>
                    ) : null}
                </View>
            </GestureDetector>
            </Animated.View>
        </Animated.View>
    );
}

function DeckColumn({ entries }: { entries: ToastEntry[] }) {
    const insets = useSafeAreaInsets();
    // A toast never covers the header (owner): the deck starts under the
    // current screen's header when it reports one, else at the safe-area top.
    const headerBottom = useCurrentSurfaceStore((st) => st.headerBottom?.y ?? 0);
    // Nor the offline band, which is pinned in the same place.
    const bannerBottom = useCurrentSurfaceStore((st) => st.bannerBottom);
    const deckTop = Math.max(insets.top, headerBottom, bannerBottom);
    const [frontSize, setFrontSize] = useState<{ width: number; height: number } | undefined>(undefined);
    const [leaving, setLeaving] = useState<{ entry: ToastEntry; depth: number }[]>([]);
    const previous = useRef<ToastEntry[]>([]);
    const leaveMs = APPEAR.out;

    useEffect(() => {
        const gone = previous.current
            .map((entry, depth) => ({ entry, depth }))
            .filter(({ entry }) => !entries.some((current) => current.id === entry.id));
        previous.current = entries;
        if (gone.length === 0) return;

        // A card that played its own exit (flicked away, a notice's flight or
        // fade) is already gone; replaying an exit would look like it came back.
        const fading = gone.filter(({ entry }) => !takeExited(entry.id));
        if (fading.length === 0) return;

        setLeaving((current) => [...current, ...fading]);
        setTimeout(() => {
            setLeaving((current) => current.filter(({ entry }) => !fading.some((f) => f.entry.id === entry.id)));
        }, leaveMs);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the queue only
    }, [entries]);

    if (entries.length === 0 && leaving.length === 0) return null;

    // While the front card leaves, the next waits in its strip and rises only
    // once the leave is done (the board's order): every card sits one deeper.
    const shift = leaving.some((l) => l.depth === 0) ? 1 : 0;

    // DEEPEST FIRST, front last. The queue array runs front -> back under FIFO
    // and later siblings paint on top, so mapping the array straight into JSX
    // would paint the newest arrival over the card the user is reading.
    const deck = entries
        .slice(0, VISIBLE_DEPTH - shift)
        .map((entry, index) => (
            <ToastSlot
                key={entry.id}
                entry={entry}
                depth={index + shift}
                frontSize={frontSize}
                onFrontSize={setFrontSize}
            />
        ))
        .reverse();

    return (
        <View testID="toast-deck" style={{ position: 'absolute', left: 0, right: 0, top: deckTop }} pointerEvents="box-none">
            {deck}
            {/* Painted above the deck: a card leaving the front slot covers the
                strips waiting behind it. */}
            {leaving.map(({ entry, depth }) => (
                <ToastSlot
                    key={`leaving-${entry.id}`}
                    entry={entry}
                    depth={depth}
                        frontSize={frontSize}
                    onFrontSize={setFrontSize}
                    leaving
                />
            ))}
        </View>
    );
}

/**
 * Mounted once, at the root, as the LAST child so it paints above the router
 * stack, the tab bar and the floating chat bubble.
 *
 * ABOVE A MODAL, TOO, on iOS. An RN `Modal` is a presented view controller, so
 * a root sibling paints UNDER it however late it mounts: a toast fired while
 * the ••• sheet or any other Modal is open would sit hidden beneath it and run
 * out its timer unseen. `FullWindowOverlay` (react-native-screens, already in
 * the binary) adds its container to the key window when it MOUNTS, which is why
 * it mounts only while the deck holds a card: each burst attaches on top of
 * whatever is presented at that moment. It is a separate native root, so it
 * needs its own `GestureHandlerRootView` or the swipe never fires. Both are
 * `box-none`: the overlay container returns no hit view of its own, so a touch
 * beside the card falls through to the screen or the Modal below.
 *
 * Android has no equivalent: an RN Modal there is its own Dialog window and
 * this deck paints under it. Toasting from inside a Modal on Android needs a
 * host mounted inside that Modal; none exists yet.
 */
export default function ToastDeck({ host = 'root' }: { host?: 'root' | 'browser' }) {
    const entries = useToastQueue((state) => state.entries);
    // The browser is a native full-screen modal and a root overlay attaches to the window once, so a card
    // up while it opens would sit under it. The browser screen hosts its own deck, which attaches when
    // the modal's view reaches the window; the root deck steps aside so there is one host at a time.
    const overBrowser = usePathname().startsWith('/logged-in/browser');
    const idle = host === 'root' && overBrowser;
    const [lingering, setLingering] = useState(false);
    // Stay mounted through the last card's exit fade, then detach.
    useEffect(() => {
        if (entries.length > 0) {
            setLingering(true);
            return;
        }
        const handle = setTimeout(() => setLingering(false), APPEAR.out + 50);
        return () => clearTimeout(handle);
    }, [entries.length]);

    if (idle || (entries.length === 0 && !lingering)) return null;

    const column = <DeckColumn entries={entries} />;
    if (Platform.OS !== 'ios') return column;
    return (
        // NOT modal to VoiceOver. The native container defaults to
        // accessibilityViewIsModal = YES, which hides EVERY view outside it: on
        // device the accessibility tree held only the toast, and a chat
        // composer under a persistent card could not be reached at all. Only
        // the card itself is an accessibility element; everything else passes.
        <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
            <GestureHandlerRootView style={StyleSheet.absoluteFill} pointerEvents="box-none">
                {column}
            </GestureHandlerRootView>
        </FullWindowOverlay>
    );
}
