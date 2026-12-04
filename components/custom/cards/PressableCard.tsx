import { DIMMED_OPACITY } from '@/components/custom/cards/press-style';
import { Pressable } from '@/components/ui/pressable';
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { useTapGuard } from './use-tap-guard';

type PressableProps = React.ComponentProps<typeof Pressable>;

interface PressableCardProps extends Omit<PressableProps, 'style'> {
    /** The recorded-verdict treatment (0.75), multiplied by the pressed one. */
    dimmed?: boolean;
}

/** Opacity while held. Static, no tween (owner: library motion only). */
const PRESSED_OPACITY = 0.88;

/**
 * A card or row that visibly reacts while held: it dims to 88% opacity.
 * The pressed state lives in React and styles an inner View: never a function
 * `style={({ pressed }) => ...}`, which is dropped on device in this app (the
 * css-interop wrapper).
 *
 * It opens on a TAP only (`useTapGuard`): a release after a sideways drag is
 * not a press, or the tab swipe and any stray drag opened the article.
 */
const PressableCard = React.forwardRef<React.ComponentRef<typeof Pressable>, PressableCardProps>(
    function PressableCard({ dimmed = false, onPressIn, onPressOut, onPress, children, ...rest }, ref) {
        const [held, setHeld] = useState(false);
        const markIn = useCallback(
            (e: GestureResponderEvent) => {
                setHeld(true);
                onPressIn?.(e);
            },
            [onPressIn],
        );
        const tap = useTapGuard(onPress, markIn);
        const handleOut = useCallback(
            (e: GestureResponderEvent) => {
                setHeld(false);
                onPressOut?.(e);
            },
            [onPressOut],
        );
        return (
            <Pressable
                ref={ref}
                {...rest}
                onPress={tap.onPress}
                onPressIn={tap.onPressIn}
                onPressOut={handleOut}
                style={dimmed ? { opacity: DIMMED_OPACITY } : undefined}
            >
                <View style={held ? { opacity: PRESSED_OPACITY } : undefined}>{children as React.ReactNode}</View>
            </Pressable>
        );
    },
);

export default PressableCard;
