// The welcome film's first and last frames as still Svgs. The last is what Reduce Motion, Lite and a phone
// where Skia does not draw see; the first stands in until the canvas has drawn. Decoration only, so no
// screen reader reads them.
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, G, Path, Rect, ClipPath } from 'react-native-svg';

import { CARD_ROWS, DOT, HEX_D, SPOTLIGHT_D, STILL_CARD_COLUMNS } from '@/components/custom/mera-logo-geometry';

import { cameraAt, emptyField, END_MS, fieldAt, GREY, GRID, placed, squircle, START_DOT, tileHalf, TILE, WHITE, type Scene } from './welcome-film';

export const squirclePath = (cx: number, cy: number, half: number): string => {
    const p = squircle(cx, cy, half);
    let d = '';
    // Each corner is a start point and three curves of three points.
    for (let i = 0; i < p.length; i += 2) d += `${i === 0 ? 'M' : i % 20 === 0 ? 'L' : (i % 20) % 6 === 2 ? 'C' : ' '}${p[i].toFixed(3)} ${p[i + 1].toFixed(3)}`;
    return d + 'Z';
};

/** One path per step of brightness, so a few dozen views draw the few hundred shapes. */
function fieldPaths(scene: Scene, t: number): { alpha: string; d: string }[] {
    const f = emptyField(), byAlpha = new Map<string, string>();
    fieldAt(scene, null, t, cameraAt(scene, t), f);
    GRID.kind.forEach((kind, n) => {
        if (!f.size[n]) return;
        const alpha = f.alpha[n].toFixed(2);
        byAlpha.set(alpha, (byAlpha.get(alpha) ?? '') + placed(kind, f.x[n], f.y[n], f.size[n]));
    });
    return [...byAlpha].map(([alpha, d]) => ({ alpha, d }));
}

/** `field` off: only the icon, under the live canvas, in case that canvas stays empty. */
export default function WelcomeStill({ scene, ink, field }: { scene: Scene; ink: string; field: boolean }) {
    const paths = useMemo(() => (field ? fieldPaths(scene, END_MS) : []), [scene, field]);
    const c = cameraAt(scene, END_MS);
    return (
        <Svg
            testID="welcome-still"
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.layer}
            width={scene.width * scene.u}
            height={scene.height * scene.u}
            viewBox={`0 0 ${scene.width} ${scene.height}`}
        >
            <Path d={squirclePath(c.x, c.y, tileHalf(scene, c))} fill={TILE} />
            {paths.map(({ alpha, d }) => <Path key={alpha} d={d} fill={ink} fillOpacity={alpha} fillRule="evenodd" />)}
            <G transform={`translate(${c.x} ${c.y}) scale(${c.k}) translate(-512 -512)`} fill="none">
                <ClipPath id="welcomeHex">
                    <Path d={HEX_D} />
                </ClipPath>
                <G clipPath="url(#welcomeHex)" stroke={GREY} strokeWidth="10">
                    {CARD_ROWS.map((y) => STILL_CARD_COLUMNS.map((x) => <Rect key={`${x}-${y}`} x={x} y={y} width="150" height="110" rx="14" />))}
                </G>
                <Path d={SPOTLIGHT_D} fill={WHITE} fillOpacity="0.3" />
                <Rect x={STILL_CARD_COLUMNS[1]} y={CARD_ROWS[1]} width="150" height="110" rx="14" stroke={WHITE} strokeWidth="16" />
                <Path d={HEX_D} stroke={WHITE} strokeWidth="24" strokeLinejoin="round" />
                <Circle cx={DOT.x} cy={DOT.y} r={DOT.r} fill={WHITE} />
            </G>
        </Svg>
    );
}

/** The film at 0: the page inside the tile, the field and the dot. */
export function WelcomeStart({ scene }: { scene: Scene }) {
    const paths = useMemo(() => fieldPaths(scene, 0), [scene]);
    return (
        <Svg style={styles.layer} width={scene.width * scene.u} height={scene.height * scene.u} viewBox={`0 0 ${scene.width} ${scene.height}`}>
            {paths.map(({ alpha, d }) => <Path key={alpha} d={d} fill={WHITE} fillOpacity={alpha} fillRule="evenodd" />)}
            <Circle cx={scene.cx} cy={START_DOT.y} r={START_DOT.r} fill={WHITE} />
        </Svg>
    );
}

const styles = StyleSheet.create({ layer: { position: 'absolute', left: 0, top: 0 } });
