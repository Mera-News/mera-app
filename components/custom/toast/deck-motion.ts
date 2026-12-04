import { APPEAR } from '@/components/ui/appear/tokens';
import { Easing, ReduceMotion } from 'react-native-reanimated';

/**
 * The toast deck's motion. Arrivals and exits are plain fades (the built-in FadeIn / FadeOut through
 * `appearIn()`, and `FADE_OUT` for the shared-value legs); only the finger-driven swipe-up-to-dismiss
 * and its snap-back are hand-written.
 */

/** The snap-back's ease-out, no bounce: cubic-bezier(0.22, 1, 0.36, 1). */
export const EASE_SETTLE = Easing.bezier(0.22, 1, 0.36, 1);

export const TOAST_MOTION = {
    /** A swipe short of dismissing returns to rest: ease-out, no bounce. */
    snapBack: { ms: 240 },
    /** Past this upward travel a released swipe dismisses; less snaps back. */
    dismissPt: 36,
    /** A fast upward flick dismisses whatever the distance (pt/s). */
    dismissVelocity: 600,
    /** A downward pull moves the card this share of the finger's travel. */
    pullDamping: 0.2,
} as const;

/** A card leaving: the shared exit fade. `Never` keeps it a fade, not a cut, on Lite and Reduce Motion. */
export const FADE_OUT = { duration: APPEAR.out, reduceMotion: ReduceMotion.Never };

/** The card's offset for a finger at `translationY`: up follows 1:1, down is damped. */
export function dragOffset(translationY: number): number {
    'worklet';
    return translationY < 0 ? translationY : translationY * TOAST_MOTION.pullDamping;
}

/** Whether a released swipe dismisses the card. */
export function swipeDismisses(translationY: number, velocityY: number): boolean {
    'worklet';
    return -translationY > TOAST_MOTION.dismissPt || -velocityY > TOAST_MOTION.dismissVelocity;
}

