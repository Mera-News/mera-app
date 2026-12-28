import { useRestartHold } from '@/lib/app-restart';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { ScrollViewProps } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import type { LegacyPanGesture } from 'react-native-gesture-handler';
import Animated, {
    ReduceMotion,
    runOnJS,
    scrollTo,
    useAnimatedRef,
    useAnimatedScrollHandler,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { hapticLight } from '@/lib/haptics';
import { EASE, MOTION, SPRING } from '@/lib/motion';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

export interface BottomSheetProps {
    /** Showing. Set false (from `onClose`) to slide it away. */
    open: boolean;
    /** Scrim tap, a drag down past the threshold, or hardware back. The parent
     *  sets `open` to false; the sheet never closes itself. */
    onClose: () => void;
    /** The sheet is fully gone (iOS: the Modal's onDismiss; Android: the
     *  slide-down ended). Present native UI (share, browser, Intercom) here,
     *  never on a timer: iOS refuses to present over a Modal still leaving. */
    onClosed?: () => void;
    children: React.ReactNode;
    testID?: string;
    /** The scrim's screen-reader label. Defaults to Cancel. */
    scrimLabel?: string;
    /** Fill the screen to just under the status bar (the first-launch tour,
     *  FinalJourney #15); children get the whole height with `flex: 1` and the
     *  whole width (no 20pt sides: the player keeps its own gutters). */
    fullHeight?: boolean;
    /** Ride above the software keyboard. Opt in for a sheet holding a text
     *  field: a KeyboardAvoidingView inside the sheet cannot lift the sheet
     *  itself, so the field ended up under the keyboard. Keep the content short
     *  enough to fit above it (a ScrollView with a max height). With `fullHeight` the sheet stays put
     *  and its content shrinks instead (lifting a full-height sheet pushes its top off screen), so a
     *  flex body and a pinned footer end above the keyboard. */
    avoidKeyboard?: boolean;
    /** Draw a grab bar in the top strip and dismiss by dragging that strip. A body that scrolls uses
     *  `BottomSheetScrollView`, which also pulls the sheet down once its content is at the top. */
    dragHandleOnly?: boolean;
    /** Drawn over the sheet in the Modal's window, which it fills: it keeps its place while the sheet moves. */
    overlay?: React.ReactNode;
}

/** Sheet board: edge to edge, top corners only, 20pt content sides. */
const SHEET_RADIUS = 24;
const CONTENT_SIDE = 20;
/** Below the safe-area bottom inset. */
const CONTENT_BOTTOM = 8;
/** Where the removed handle row's 17pt used to sit. */
const CONTENT_TOP = 17;
/** A full-height sheet stops this far under the status bar. */
const FULL_HEIGHT_TOP_GAP = 8;
/** The grab strip of a `dragHandleOnly` sheet: the bar 8pt from the top, 12pt above the content. */
const GRAB = { top: 8, width: 36, height: 5, below: 12 } as const;

/** A worklet takes a plain function: `Keyboard` itself is undefined on the UI thread, and reading `.dismiss` there crashes. */
const dismissKeyboard = () => Keyboard.dismiss();

/**
 * How far a keyboard-avoiding sheet rises: the keyboard minus the bottom safe
 * area, which the keyboard covers and the content already pads for (lifting by
 * the whole keyboard left that padding as an empty band above it).
 */
export function keyboardLiftFor(keyboardHeight: number, bottomInset: number): number {
    return Math.max(0, keyboardHeight - bottomInset);
}

/** Drag this far, or flick this fast, to dismiss. */
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 800;
/** Without it Reanimated lands the timing at once under Reduce Motion or Lite, and the fade is a cut.
 *  `?.`: a test's cut-down Reanimated mock has no `ReduceMotion`. */
const KEEP_FADE = ReduceMotion?.Never;
/** If the Modal never reports onShow, rise anyway this long after layout. */
const PRESENT_FALLBACK_MS = 150;

// The Modal covers the tab bar, but a sheet mounted in a tab screen reads that screen's
// insets, whose bottom includes the bar (~83pt): Cancel sat 88pt above the edge. Pad for
// the window's own home indicator.
function useWindowBottomInset(): number {
    const insets = useSafeAreaInsets();
    return initialWindowMetrics?.insets.bottom ?? insets.bottom;
}

/** What the sheet keeps free under its content: a body that runs to the screen's edge takes it back. */
export function useSheetBottomPadding(): number {
    return useWindowBottomInset() + CONTENT_BOTTOM;
}

type Shared = { get(): number; set(v: number): void };
interface BodyScroll {
    pan: LegacyPanGesture;
    native: ReturnType<typeof Gesture.Native>;
    scrollY: Shared;
    drag: Shared;
}
const BodyScrollContext = createContext<BodyScroll | null>(null);

/** Under a pixel: iOS can settle a "top" offset at a fraction (0.33 on a 3x screen after a resize). */
const AT_TOP = 0.5;
/** Scroll ticks to the JS thread at most this often (`notifyScrollTick` throttles to 150 ms itself). */
const TICK_MS = 100;

/**
 * One update of a body pull. While the sheet is out (`drag > 0`) it owns the gesture, so a finger that
 * reverses moves it back up instead of freezing it; at rest it moves only once the content is at its top,
 * measured from the point where it got there (`anchor`).
 */
export function nextPull(drag: number, scrollY: number, translationY: number, anchor: number): { drag: number; anchor: number } {
    'worklet';
    if (drag === 0 && scrollY > AT_TOP) return { drag: 0, anchor: translationY };
    return { drag: Math.max(0, translationY - anchor), anchor };
}

/**
 * The scrolling body of a `dragHandleOnly` sheet. A pull down from the content's top moves the sheet
 * (and dismisses it past the distance or velocity); scrolled down, the same pull scrolls the content.
 * While the sheet is pulled the content is held at its top. `bounces` is off so the pull at the top is
 * never taken by the rubber band.
 */
export function BottomSheetScrollView({ onContentSizeChange, ...props }: ScrollViewProps) {
    const body = useContext(BodyScrollContext);
    // Only the shared values go into the worklet, never the gesture objects beside them.
    const scrollY = body?.scrollY;
    const drag = body?.drag;
    const ref = useAnimatedRef<Animated.ScrollView>();
    const lastTick = useSharedValue(0);
    const onScroll = useAnimatedScrollHandler({
        onScroll: (e) => {
            if (drag && drag.get() > 0) {
                scrollTo(ref, 0, 0, false);
                scrollY?.set(0);
                return;
            }
            scrollY?.set(e.contentOffset.y);
            const now = Date.now();
            if (now - lastTick.get() < TICK_MS) return;
            lastTick.set(now);
            runOnJS(notifyScrollTick)();
        },
    });
    const scroll = (
        <Animated.ScrollView
            {...props}
            ref={ref}
            bounces={false}
            overScrollMode="never"
            scrollEventThrottle={16}
            onScroll={onScroll}
            onContentSizeChange={(w, h) => {
                notifyScrollTick();
                onContentSizeChange?.(w, h);
            }}
        />
    );
    return body ? <GestureDetector gesture={Gesture.Simultaneous(body.pan, body.native)}>{scroll}</GestureDetector> : scroll;
}

/**
 * The ONE bottom sheet (FinalMotion "Sheets"): an RN Modal over the tab bar,
 * the scrim, the flat modalBase surface (no grab handle). Rises and leaves
 * as the chat does (MOTION.sheet, arrive then leave); drag down to dismiss; Reduce Motion and Lite fade in place.
 *
 * The rise waits until the sheet can be SEEN (the Modal presented AND the sheet
 * laid out). Started earlier it ran behind a Modal not yet on screen, and the
 * reader saw a dark scrim with the sheet already most of the way up. The Modal
 * stays shown until the slide-down ends, so `onClosed` is a real "gone".
 *
 * Content does not scroll for you: wrap a long body in a ScrollView with a
 * max height.
 */
export function BottomSheet({ open, onClose, onClosed, children, testID, scrimLabel, fullHeight, avoidKeyboard, dragHandleOnly, overlay }: BottomSheetProps) {
    useRestartHold(open, 'overlay:sheet', 'auto');
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const bottomInset = useWindowBottomInset();
    const { height: windowHeight } = useWindowDimensions();
    // Lite and Reduce Motion: the sheet fades in place, it never moves and never cuts.
    const systemReduce = useReducedMotion();
    const reduceMotion = !useMotionAllowed() || systemReduce;
    // How far the keyboard covers the screen, animated with it. RN's own Keyboard events, not
    // react-native-keyboard-controller: the kit loads in every Jest suite, which has no native module.
    const keyboardLift = useSharedValue(0);
    useEffect(() => {
        // shortcut: iOS only; an Android Modal window resizes for the keyboard itself (adjustResize). Lift there too if an emulator capture shows the field covered.
        if (!avoidKeyboard || !open || Platform.OS !== 'ios') return;
        const show = Keyboard.addListener('keyboardWillShow', (e) => {
            keyboardLift.set(withTiming(keyboardLiftFor(e.endCoordinates.height, bottomInset), { duration: e.duration || 250 }));
        });
        const hide = Keyboard.addListener('keyboardWillHide', (e) => {
            keyboardLift.set(withTiming(0, { duration: e.duration || 250 }));
        });
        return () => {
            show.remove();
            hide.remove();
            keyboardLift.set(0);
        };
    }, [avoidKeyboard, open, keyboardLift, bottomInset]);

    const [shown, setShown] = useState(open);
    const [presented, setPresented] = useState(false);
    const [laidOut, setLaidOut] = useState(false);
    const progress = useSharedValue(0);
    const drag = useSharedValue(0);
    const rose = useRef(false);
    const onClosedRef = useRef(onClosed);
    // Synced after commit, never during render (a render-time ref write makes
    // the React Compiler skip the whole component). onClosed only ever fires
    // after a commit, so it always reads the latest.
    useLayoutEffect(() => {
        onClosedRef.current = onClosed;
    }, [onClosed]);

    useEffect(() => {
        if (!open || presented || !laidOut) return;
        const id = setTimeout(() => setPresented(true), PRESENT_FALLBACK_MS);
        return () => clearTimeout(id);
    }, [open, presented, laidOut]);

    // Rise once shown and visible.
    useLayoutEffect(() => {
        if (!open) return;
        setShown(true);
        if (!presented || !laidOut) return;
        rose.current = true;
        drag.set(0);
        // `.set`, not `.value =`: the React Compiler rejects assigning to a
        // hook's return value and would skip the component.
        progress.set(
            withTiming(1, {
                duration: reduceMotion ? MOTION.sheet.reduce : MOTION.sheet.open,
                easing: EASE.arrive,
                reduceMotion: KEEP_FADE,
            }),
        );
        void hapticLight();
    }, [open, presented, laidOut, reduceMotion, progress, drag]);

    const finish = useCallback(() => {
        setShown(false);
        setPresented(false);
        setLaidOut(false);
        // iOS reports the real dismissal through Modal.onDismiss.
        if (Platform.OS !== 'ios') onClosedRef.current?.();
    }, []);

    // Fall: when `open` turns false.
    useLayoutEffect(() => {
        if (open) return;
        if (!rose.current) {
            if (shown) finish();
            return;
        }
        rose.current = false;
        progress.set(
            withTiming(
                0,
                {
                    duration: reduceMotion ? MOTION.sheet.reduce : MOTION.sheet.close,
                    easing: EASE.leave,
                    reduceMotion: KEEP_FADE,
                },
                (finished) => {
                    if (finished) runOnJS(finish)();
                },
            ),
        );
        // A re-run while `open` stays false finds `rose` false: at most it ends a
        // fall early (Reduce Motion flipped mid-close), never starts a second one.
    }, [open, shown, finish, progress, reduceMotion]);

    const pan = Gesture.Pan()
        .enabled(open)
        .activeOffsetY(10)
        .failOffsetX([-20, 20])
        .onUpdate((e) => {
            drag.set(Math.max(0, e.translationY));
        })
        .onEnd((e) => {
            if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
                runOnJS(onClose)();
                return;
            }
            drag.set(withSpring(0, SPRING.settle));
        });

    // A pull on the scrolling body: the sheet only starts to move once the content is at its top, measured from there.
    const scrollY = useSharedValue(0);
    const anchor = useSharedValue(0);
    const bodyNative = Gesture.Native();
    const bodyPan = Gesture.Pan()
        .withTestId('bottom-sheet-body-pan')
        .enabled(open)
        .activeOffsetY(10)
        .failOffsetX([-20, 20])
        .onStart(() => {
            anchor.set(0);
        })
        .onUpdate((e) => {
            const next = nextPull(drag.get(), scrollY.get(), e.translationY, anchor.get());
            anchor.set(next.anchor);
            drag.set(next.drag);
        })
        .onEnd((e) => {
            const d = drag.get();
            // `d > 0`: a flick while scrolled down must scroll, not close.
            if (d > DISMISS_DISTANCE || (d > 0 && e.velocityY > DISMISS_VELOCITY)) {
                // With the keyboard up a pull hides the keyboard (iOS habit), never the sheet and the typed words.
                if (keyboardLift.get() > 0) runOnJS(dismissKeyboard)();
                else {
                    runOnJS(onClose)();
                    return;
                }
            }
            drag.set(withSpring(0, SPRING.settle));
        });
    const bodyScroll = { pan: bodyPan, native: bodyNative, scrollY, drag };

    const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
    // A full-height sheet never rises with the keyboard: its content shrinks by this spacer instead.
    const shrinks = !!fullHeight;
    const spacerStyle = useAnimatedStyle(() => ({ height: shrinks ? keyboardLift.value : 0 }));
    const sheetStyle = useAnimatedStyle(() => {
        const lift = shrinks ? 0 : -keyboardLift.value;
        return reduceMotion
            ? { opacity: laidOut ? progress.value : 0, transform: [{ translateY: lift }] }
            : {
                  opacity: laidOut ? 1 : 0,
                  transform: [{ translateY: (1 - progress.value) * windowHeight + drag.value + lift }],
              };
    });

    // Two layers: the outer one moves, the inner one clips the material to the top corners.
    const sheet = (
        <Animated.View
            testID={testID}
            // It would hide the overlay from VoiceOver; the Modal already keeps focus in its own window.
            accessibilityViewIsModal={!overlay}
            onLayout={() => setLaidOut(true)}
            style={[fullHeight && { height: windowHeight - insets.top - FULL_HEIGHT_TOP_GAP }, sheetStyle]}
        >
            <View
                testID={testID ? `${testID}-surface` : undefined}
                style={[styles.sheetClip, fullHeight && styles.grow, { borderTopColor: colors.line, backgroundColor: colors.modalBase }]}
            >
                {dragHandleOnly ? (
                    <GestureDetector gesture={pan}>
                        <View style={styles.grabStrip} testID={testID ? `${testID}-grab` : undefined}>
                            <View
                                accessibilityElementsHidden
                                importantForAccessibility="no-hide-descendants"
                                style={[styles.grab, { backgroundColor: colors.line }]}
                            />
                        </View>
                    </GestureDetector>
                ) : null}
                <View
                    testID={testID ? `${testID}-content` : undefined}
                    style={[
                        fullHeight ? styles.grow : styles.contentSides,
                        { paddingTop: dragHandleOnly ? 0 : CONTENT_TOP, paddingBottom: bottomInset + CONTENT_BOTTOM },
                    ]}
                >
                    <BodyScrollContext.Provider value={bodyScroll}>{children}</BodyScrollContext.Provider>
                    {shrinks && avoidKeyboard ? <Animated.View style={spacerStyle} testID={testID ? `${testID}-keyboard-spacer` : undefined} /> : null}
                </View>
            </View>
        </Animated.View>
    );

    return (
        <Modal
            visible={shown}
            transparent
            animationType="none"
            statusBarTranslucent
            onShow={() => setPresented(true)}
            onDismiss={() => onClosedRef.current?.()}
            onRequestClose={onClose}
        >
            <GestureHandlerRootView style={styles.fill}>
                <Animated.View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrimStyle]}
                />
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={scrimLabel ?? t('common.cancel')}
                    testID={testID ? `${testID}-scrim` : undefined}
                />
                {dragHandleOnly ? sheet : <GestureDetector gesture={pan}>{sheet}</GestureDetector>}
                {overlay}
            </GestureHandlerRootView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    // Sheet board: full width, square to the screen's bottom edge, 24pt top
    // corners and a 1pt top hairline; flat base fill, no grab handle.
    sheetClip: {
        borderTopLeftRadius: SHEET_RADIUS,
        borderTopRightRadius: SHEET_RADIUS,
        borderTopWidth: 1,
        overflow: 'hidden',
    },
    contentSides: { paddingHorizontal: CONTENT_SIDE },
    grow: { flex: 1 },
    grabStrip: { alignItems: 'center', paddingTop: GRAB.top, paddingBottom: GRAB.below },
    grab: { width: GRAB.width, height: GRAB.height, borderRadius: 3 },
});
