import MeraToast, { type ToastTone } from '@/components/custom/toast/MeraToast';
import { FADE_OUT } from '@/components/custom/toast/deck-motion';
import { markExited } from '@/components/custom/toast/exited-cards';
import { APPEAR } from '@/components/ui/appear/tokens';
import { useIsToastFront } from '@/components/ui/toast';
import { Check, Undo2, X, type LucideIcon } from 'lucide-react-native';
import React, { useEffect } from 'react';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

/**
 * How long the toast sits FULLY OPAQUE before it starts leaving, so it can be READ
 * (FinalInbox #1: 4 s). The fade is the epilogue, not the message.
 */
export const NOTIFIED_TOAST_HOLD_MS = 4000;

/** Total on-screen lifetime, so the caller can size the toast's `duration` to match exactly: an
 *  over-long duration would leave an invisible toast mounted over the UI after the fade finished. */
export function notifiedToastDurationMs(): number {
    return NOTIFIED_TOAST_HOLD_MS + APPEAR.out;
}

export interface NotifiedToastProps {
    title: string;
    body: string;
    /** From the notice's type (`notice-tone.ts`). */
    tone: ToastTone;
    icon?: LucideIcon;
    /** The queue id, marked as exited once this card's own leave starts. */
    toastId?: string;
    /** Screen reader on: no timed exit; it leaves only when dismissed. */
    persistent?: boolean;
    /**
     * The notice's one action (its row's first), when it has one: a check beside a skip, or the undo arrow
     * when the action takes back what the notice says (a check there would read as "fine").
     */
    button?: {
        readonly label: string;
        readonly onPress: () => void;
        readonly undoes?: boolean;
        readonly skipLabel: string;
        readonly onSkip: () => void;
    };
    /** false: no fade of its own; the deck's default exit closes it. */
    fly?: boolean;
}

/**
 * The animated body of the "notified" toast: the hold, then a plain fade out (the same fade as every
 * exit). The fade passes `ReduceMotion.Never` so Lite and Reduce Motion, which would otherwise land
 * it at once, still fade rather than cut.
 */
const NotifiedToast: React.FC<NotifiedToastProps> = ({
    title,
    body,
    tone,
    icon,
    toastId,
    persistent = false,
    button,
    fly = true,
}) => {
    const progress = useSharedValue(0);
    // The deck can hold this card BEHIND another one. Its lifetime is sized to this animation exactly
    // (`notifiedToastDurationMs`), and the queue only starts that clock once the card reaches the
    // front, so the fade has to wait for the same moment.
    const isFront = useIsToastFront();

    useEffect(() => {
        if (!fly || !isFront || persistent) return;
        // HOLD fully opaque first so the notification is actually readable, then fade.
        progress.value = withDelay(NOTIFIED_TOAST_HOLD_MS, withTiming(1, FADE_OUT), ReduceMotion.Never);
        // From the leave on, this card's exit is its own: the deck must not
        // replay one from rest. Before it (a button press) the deck's exit runs.
        if (!toastId) return;
        const handle = setTimeout(() => markExited(toastId), NOTIFIED_TOAST_HOLD_MS);
        return () => clearTimeout(handle);
    }, [progress, isFront, persistent, fly, toastId]);

    const animatedStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));

    return (
        <Animated.View style={animatedStyle}>
            <MeraToast
                tone={tone}
                icon={icon}
                title={title}
                // Beside the buttons only the title is drawn; what an undo brings back stays named.
                body={(!button || button.undoes) && body ? body : undefined}
                announcement={body ? `${title}${/[?!.।؟？。]$/.test(title) ? '' : '.'} ${body}` : title}
                actions={
                    button
                        ? [
                              { label: button.skipLabel, icon: X, onPress: button.onSkip, testID: 'notified-toast-skip' },
                              {
                                  label: button.label,
                                  icon: button.undoes ? Undo2 : Check,
                                  onPress: button.onPress,
                                  primary: true,
                                  testID: 'notified-toast-button',
                              },
                          ]
                        : []
                }
            />
        </Animated.View>
    );
};

export default NotifiedToast;
