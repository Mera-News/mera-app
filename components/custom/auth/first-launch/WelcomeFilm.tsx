// What moves on the welcome page beside its words: the film (welcome-lottie's animation, put to the page's clock
// frame by frame, so the two never part) and the title's line, which opens into the button.
import LottieView from 'lottie-react-native';
import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedProps, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { END_MS, lineAt, LOOP_MS, WHITE, type Scene } from './welcome-film';
import type { Film } from './welcome-lottie';

const AnimatedLottie = Animated.createAnimatedComponent(LottieView);
/** iOS says that a file has loaded, or has failed, only to a view that is already up: this one is up before the film is made. */
const EMPTY = { v: '5.7.0', fr: 60, ip: 0, op: 1, w: 1, h: 1, assets: [], layers: [] };

interface WelcomeFilmProps {
    clock: SharedValue<number>;
    /** Null until it is made. */
    film: Film | null;
    onLoaded: () => void;
    onFail: () => void;
}

export default memo(function WelcomeFilm({ clock, film, onLoaded, onFail }: WelcomeFilmProps) {
    'use no memo';
    const progress = useAnimatedProps(() => {
        const t = clock.get();
        return { progress: (t < END_MS ? t : END_MS + ((t - END_MS) % LOOP_MS)) / (END_MS + LOOP_MS) };
    });
    const source = film?.json ?? EMPTY;
    return (
        <View testID="welcome-film" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.layer}>
            <AnimatedLottie
                testID="welcome-lottie"
                source={source as never}
                animatedProps={progress}
                autoPlay={false}
                loop={false}
                onAnimationLoaded={film ? onLoaded : undefined}
                onAnimationFailure={onFail}
                style={{ width: source.w as number, height: source.h as number }}
            />
        </View>
    );
});

interface TitleBarProps {
    /** The page's own clock. */
    time: SharedValue<number>;
    scene: Scene;
    pen: Film['pen'];
    ink: string;
    /** The button's colour, which the line takes as it opens. */
    pill: string;
}

/** The line under the title: two round ends and the stretch between them, only moved and scaled. */
export function TitleBar(props: TitleBarProps) {
    return (
        // Left to right always: the pieces are placed from the page's left edge.
        <View testID="welcome-line" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ltr]}>
            <BarPart {...props} part="left" />
            <BarPart {...props} part="right" />
            <BarPart {...props} part="body" />
        </View>
    );
}

function BarPart({ time, scene, pen, ink, pill, part }: TitleBarProps & { part: 'left' | 'right' | 'body' }) {
    'use no memo';
    const size = scene.button.height * scene.u;
    const style = useAnimatedStyle(() => {
        const l = lineAt(scene, pen, time.get());
        if (!l) return { opacity: 0, backgroundColor: ink, transform: [{ translateX: 0 }, { translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }] };
        const round = Math.min(l.height, l.width), width = part === 'body' ? l.width - round : round;
        const x = part === 'right' ? l.x + l.width - round / 2 : part === 'left' ? l.x + round / 2 : l.x + l.width / 2;
        return {
            opacity: 1,
            // White while the tile is under it.
            backgroundColor: l.onTile ? WHITE : interpolateColor(l.opened, [0, 1], [ink, pill]),
            transform: [{ translateX: x - size / 2 }, { translateY: l.y - size / 2 }, { scaleX: width / size }, { scaleY: (part === 'body' ? l.height : round) / size }],
        };
    });
    return <Animated.View style={[styles.layer, { width: size, height: size, borderRadius: part === 'body' ? 0 : size / 2 }, style]} />;
}

const styles = StyleSheet.create({
    layer: { position: 'absolute', left: 0, top: 0 },
    ltr: { direction: 'ltr' },
});
