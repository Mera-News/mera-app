import { Box } from '@/components/ui/box';
import { MOTION } from '@/lib/motion';
import { tint, useColors } from '@/lib/theme/tokens';
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

interface FlatCardSurfaceProps {
    /** Outer spacing (margins) for the host's list. */
    className?: string;
    /** The new-card halo: a crimson glow while on, fading out when it turns false. */
    halo?: boolean;
    children: React.ReactNode;
}

/** A new card's crimson halo (a mark): fades away once the card counts as seen.
 *  A layer BEHIND the row, so it renders the same on iOS and Android (an
 *  Android elevation shadow ignores most of a shadow colour). */
const CardHalo: React.FC<{ on: boolean }> = ({ on }) => {
    const colors = useColors();
    const opacity = useSharedValue(on ? 1 : 0);
    React.useEffect(() => {
        opacity.value = withTiming(on ? 1 : 0, { duration: MOTION.halo.fade, easing: Easing.out(Easing.ease) });
    }, [on, opacity]);
    const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
    return (
        <Animated.View
            pointerEvents="none"
            testID="card-halo"
            style={[
                {
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    boxShadow: `0px 2px 14px 1px ${tint(colors.accentMark, 0.55)}`,
                },
                style,
            ]}
        />
    );
};

/**
 * The Feed's article row (ArticleCardBase's `flat` treatment), in ONE place.
 * A row, not a box (owner: the boards' row view): no fill and no border
 * around it, one hairline under it. The halo sits behind the row.
 */
const FlatCardSurface: React.FC<FlatCardSurfaceProps> = ({ className, halo, children }) => {
    const { line } = useColors();
    return (
        <Box className={className}>
            {halo !== undefined ? <CardHalo on={halo} /> : null}
            <Box testID="card-surface" style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }}>
                {children}
            </Box>
        </Box>
    );
};

export default FlatCardSurface;
