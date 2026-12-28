// What Mera is doing, as one small drawing: a list (finding topics), a tray (fetching news), a sheet
// (reading) and a pen (writing). Still parts are one Svg; each moving part is its own small Svg in an
// Animated.View, so only transforms and opacity change, on the UI thread.

import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { LIST_ENDS, listCap, listLine, penLine, penTip, sheetLine, TRAY_Y, trayLine, type Frame } from './glyph-frames';
import { RowContext, rowsOnScreen, useWorkClock } from './work-clock';

export type GlyphKind = 'list' | 'tray' | 'sheet' | 'pen';

export interface StateGlyphProps {
    readonly kind: GlyphKind;
    readonly size: 12 | 14 | 16 | 20 | 56;
    /** The colour of the words beside it. */
    readonly color: string;
    readonly moving: boolean;
    readonly testID?: string;
}

const REST: Frame = { x: 0, y: 0, o: 1 };
const GONE: Frame = { x: 0, y: 0, o: 0 };
// The still tray: three lines on their way down, the fourth not there.
const TRAY_STILL: Frame[] = [2.4 - TRAY_Y, 0, 10.4 - TRAY_Y].map((y, i) => ({ x: 0, y, o: i === 0 ? 0.5 : 1 }));

const StateGlyph: React.FC<StateGlyphProps> = ({ kind, size, color, moving, testID }) => {
    const active = useAnimationsActive();
    const motion = useMotionAllowed();
    const run = loopRuns(active, motion, !moving);
    const clock = useWorkClock(run);
    const row = useContext(RowContext);
    const onScreen = row !== null ? rowsOnScreen() : null;
    const { mirror } = useOnboardingDirection();

    const k = size / 16;
    const width = size === 56 ? 1.1 : 1.5;
    const stroke = {
        fill: 'none',
        stroke: color,
        strokeWidth: width,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
    } as const;
    const box = { width: size, height: size };

    const move = (frame: (t: number) => Frame, still: Frame, children: React.ReactNode, key?: number) => (
        <Part key={key} clock={run ? clock : null} onScreen={run ? onScreen : null} row={row} frame={frame} still={still} k={k}>
            <Svg width={size} height={size} viewBox="0 0 16 16">
                {children}
            </Svg>
        </Part>
    );
    const still = (children: React.ReactNode) => (
        <Svg style={styles.abs} width={size} height={size} viewBox="0 0 16 16">
            {children}
        </Svg>
    );
    // A view that cuts what moves at the left of `x`.
    const clip = (x: number, children: React.ReactNode, key?: number) => (
        <View key={key} style={[styles.abs, styles.clip, box, { left: x * k }]}>
            <View style={[box, { left: -x * k }]}>{children}</View>
        </View>
    );

    return (
        <View
            testID={testID ?? `state-glyph-${kind}`}
            style={[box, styles.glyph, mirror === -1 && (kind === 'list' || kind === 'pen') ? styles.mirrored : null]}
            {...DECORATIVE_ICON_A11Y}
        >
            {kind === 'list' ? (
                <>
                    {still([3, 8, 13].map((y) => <Circle key={y} cx={2.6} cy={y} r={size === 56 ? 0.95 : 1.2} fill={color} />))}
                    {LIST_ENDS.map((end, n) => {
                        const y = 3 + 5 * n;
                        return clip(
                            6.6,
                            move((t) => { 'worklet'; return listLine(n, t); }, REST, <Path d={`M6.6 ${y}H${end}`} {...stroke} />),
                            n,
                        );
                    })}
                    {LIST_ENDS.map((end, n) =>
                        move((t) => { 'worklet'; return listCap(n, t); }, REST, <Circle cx={6.6} cy={3 + 5 * n} r={width / 2} fill={color} />, n + 3),
                    )}
                </>
            ) : kind === 'tray' ? (
                <>
                    {still(<Path d="M2.25 9.75V12a2 2 0 0 0 2 2h7.5a2 2 0 0 0 2-2V9.75" {...stroke} />)}
                    {[0, 1, 2, 3].map((j) =>
                        move(
                            (t) => { 'worklet'; return trayLine(j, t); },
                            TRAY_STILL[j] ?? GONE,
                            <Path d={j % 2 === 0 ? `M5 ${TRAY_Y}H11` : `M6 ${TRAY_Y}H10`} {...stroke} />,
                            j,
                        ),
                    )}
                </>
            ) : kind === 'sheet' ? (
                <>
                    {still(
                        <>
                            <Rect x={2.75} y={1.5} width={10.5} height={13} rx={1.9} {...stroke} />
                            <Path d="M5.75 5H10.25M5.75 11H9" {...stroke} strokeOpacity={0.55} />
                        </>,
                    )}
                    {move((t) => { 'worklet'; return sheetLine(t); }, REST, <Path d="M.9 8H15.1" {...stroke} />)}
                </>
            ) : (
                <>
                    {clip(1.25, move((t) => { 'worklet'; return penLine(t); }, REST, <Path d="M2 14.25H8.6" {...stroke} />))}
                    {move(
                        (t) => { 'worklet'; return penTip(t); },
                        REST,
                        <Path
                            d="M-.15 0 .55-2.75 4.35-9.35a1.25 1.25 0 0 1 2.15 1.25L2.7-1.5Z"
                            transform="translate(8.6 13.3)"
                            {...stroke}
                        />,
                    )}
                </>
            )}
        </View>
    );
};

interface PartProps {
    /** Null for a still glyph, which then listens to nothing and is not redrawn. */
    clock: ReturnType<typeof useWorkClock> | null;
    onScreen: ReturnType<typeof rowsOnScreen> | null;
    row: string | null;
    frame: (t: number) => Frame;
    still: Frame;
    k: number;
    children: React.ReactNode;
}

function Part({ clock, onScreen, row, frame, still, k, children }: PartProps) {
    const style = useAnimatedStyle(() => {
        const rows = onScreen?.value;
        const f = clock && (!rows || rows.includes(row!)) ? frame(clock.value) : still;
        return { opacity: f.o, transform: [{ translateX: f.x * k }, { translateY: f.y * k }] };
    });
    return <Animated.View style={[styles.abs, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
    // Its parts are placed by `left`, which a right-to-left layout would swap.
    glyph: { direction: 'ltr' },
    mirrored: { transform: [{ scaleX: -1 }] },
    abs: { position: 'absolute', left: 0, top: 0 },
    clip: { overflow: 'hidden' },
});

export default StateGlyph;
