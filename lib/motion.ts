// The app's motion, one name per row of the FinalMotion board, so a design
// review checks a screen against a name rather than a number someone typed.
//
// Owner rule (snappy): use the library's own animation first (react-native-screens
// transitions, Reanimated's built-in presets such as FadeIn / LinearTransition,
// RN LayoutAnimation). Hand-written motion only where the flow needs it (a sheet's
// rise, a modal's scale, a finger letting go), in as little code as possible;
// decoration gets none. Enter and exit fades are components/ui/appear.

import { I18nManager } from 'react-native';
import { Easing, withSequence, withTiming } from 'react-native-reanimated';

export const EASE = {
    /** Things arriving: cubic-bezier(0.16, 1, 0.3, 1). */
    arrive: Easing.bezier(0.16, 1, 0.3, 1),
    /** Things leaving. */
    leave: Easing.in(Easing.cubic),
    /** Moving across the screen: cubic-bezier(0.65, 0, 0.35, 1). */
    across: Easing.bezier(0.65, 0, 0.35, 1),
    linear: Easing.linear,
} as const;

export const SPRING = {
    /** Switches and modals: a whisper of overshoot. */
    settle: { damping: 18, stiffness: 250 },
    /** A drag released (the Mera button landing in a corner). */
    drag: { damping: 16, stiffness: 220 },
} as const;

/** Durations in ms, keyed by the FinalMotion row they implement. */
export const MOTION = {
    sheet: { open: 200, close: 150, reduce: 100 },
    smallModal: { fromScale: 0.96, toScale: 0.98, in: 150, out: 110 },
    status: { open: 260, close: 180 },
    supportSubList: { duration: 150 },
    pinShake: { offsets: [8, -8, 7, -7, 5, -5, 3, -3, 0], duration: 300 },
    launchLogo: { duration: 300 },
    shimmer: { loop: 1600, delay: 200, contentFade: 150 },
    chat: { open: 200, close: 150, reduce: 120 },
} as const;

/** The wrong-PIN / wrong-code shake (FinalMotion): left and right, decaying,
 *  300 ms in all. Assign it to a translateX shared value. */
export function shakeX(): number {
    const { offsets, duration } = MOTION.pinShake;
    const step = duration / offsets.length;
    const [first, ...rest] = offsets.map((o) => withTiming(o, { duration: step }));
    return withSequence(first, ...rest);
}

/**
 * 'logical' follows the reading direction; 'physical' never mirrors. The Mera
 * button's corners are physical (owner rule), everything that means "toward
 * the end of the line" is logical.
 */
export type InlineMode = 'logical' | 'physical';

/** +1 when the reading end is to the right, -1 in RTL. Physical is always +1.
 *  Plain JS: read it on the JS thread and capture the number in a worklet. */
export function inlineSign(mode: InlineMode = 'logical'): 1 | -1 {
    return mode === 'logical' && I18nManager.isRTL ? -1 : 1;
}

/** A horizontal offset toward the reading end, mirrored in RTL. */
export function inlineX(x: number, mode: InlineMode = 'logical'): number {
    return x * inlineSign(mode);
}
