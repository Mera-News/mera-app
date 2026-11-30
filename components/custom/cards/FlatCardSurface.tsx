import { Box } from '@/components/ui/box';
import { MOTION } from '@/lib/motion';
import { tint, useColors } from '@/lib/theme/tokens';
import React from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

interface FlatCardSurfaceProps {
    /** Outer spacing (margins) for the host's list; the surface itself is fixed. */
    className?: string;
    /** The new-card halo: an orange glow while on, fading out when it turns false. */
    halo?: boolean;
    children: React.ReactNode;
}

/** Rounded-2xl at this app's 14pt rem; the shadow layers follow the surface. */
const RADIUS = 14;

/** A new card's crimson halo (a mark): fades away once the card counts as seen.
 *  A layer BEHIND the surface, outside its clip, so it renders the same on iOS
 *  and Android (an Android elevation shadow ignores most of a shadow colour). */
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
                    borderRadius: RADIUS,
                    boxShadow: `0px 2px 14px 1px ${tint(colors.accentMark, 0.55)}`,
                },
                style,
            ]}
        />
    );
};

/**
 * The Dashboard's floating card surface, in ONE place: the article cards'
 * `flat` treatment (ArticleCardBase) and the followed-story rows
 * (TrackedStoriesScreen) both draw it, so they cannot drift apart (owner:
 * "make these cards similar to the translucent cards like the article cards").
 *
 * Flat: an opaque `surface` panel with a hairline edge, no shadow. The halo
 * lives on the outer, non-clipping Box, behind the clipped inner surface.
 */
const FlatCardSurface: React.FC<FlatCardSurfaceProps> = ({ className, halo, children }) => {
    const { surface } = useColors();
    return (
        <Box className={`rounded-2xl${className ? ` ${className}` : ''}`} style={{ borderRadius: RADIUS }}>
            {halo !== undefined ? <CardHalo on={halo} /> : null}
            <Box
                testID="card-surface"
                className="rounded-2xl overflow-hidden border border-line"
                style={{ backgroundColor: surface }}
            >
                {children}
            </Box>
        </Box>
    );
};

export default FlatCardSurface;
