// The last page's still field: small faint shapes that fade from the middle, with a check of 28 pieces at
// full size. One path per step of brightness, as WelcomeStill draws its field. Decoration only.
import React, { useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';

import { placed } from '@/components/custom/auth/first-launch/welcome-film';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

/** The check, by row: y, then each piece's x, on a 390 wide screen with the field's middle at y 188.5. */
export const CHECK: [y: number, x: number[]][] = [
    [156, [255, 270]],
    [169, [247.5, 262.5]],
    [182, [240, 255]],
    [195, [217.5, 232.5, 247.5]],
    [208, [120, 135, 210, 225]],
    [221, [127.5, 142.5, 202.5, 217.5]],
    [234, [135, 150, 165, 195, 210]],
    [247, [157.5, 172.5, 187.5, 202.5]],
    [260, [165, 180]],
];
const LIT = new Set(CHECK.flatMap(([y, xs]) => xs.map((x) => `${x - 195},${y - 188.5}`)));

export const UNIT = 12.4; // a field shape's unit at size 1, as in the light's loop
export const KIND = [3, 0, 1, 2]; // hexagon, dot, card, triangle
const sizeAt = (strength: number) => UNIT * (0.38 + 0.72 * strength);

/** The field round a middle: shapes 15 apart, rows 13 apart, every second row moved 7.5. */
export function stillPaths(midX: number, midY: number): { field: [strength: string, d: string][]; check: string } {
    const field = new Map<string, string>();
    let check = '';
    for (let row = -10; row < 10; row++) {
        const moved = row % 2 === 0 ? 1 : 0;
        const dy = (row + 0.5) * 13;
        for (let k = -17; k <= 16; k++) {
            const dx = 15 * k + moved * 7.5;
            const kind = KIND[(((k + 2 + moved) % 4) + 4) % 4];
            if (LIT.has(`${dx},${dy}`)) {
                check += placed(kind, midX + dx, midY + dy, sizeAt(0.62));
                continue;
            }
            // Gone about 245 from the middle, sooner above and below than to the sides.
            const strength = 0.32 * (1 - Math.hypot(dx, 1.25 * dy) / 245);
            if (strength < 0.035) continue;
            const step = strength.toFixed(2);
            field.set(step, (field.get(step) ?? '') + placed(kind, midX + dx, midY + dy, sizeAt(strength)));
        }
    }
    return { field: [...field], check };
}

/** `middle`: the y of the field's middle, 188.5 on an iPhone 13 and 136 on a small one. */
export default function SetupLightStill({ width, middle, part }: { width: number; middle: number; part?: 'field' | 'check' }) {
    const dark = useThemeMode() === 'dark';
    const ink = useColors().ink;
    const color = dark ? '#EDEDED' : ink;
    const { field, check } = useMemo(() => stillPaths(width / 2, middle), [width, middle]);
    return (
        <Svg
            testID={part ? `setup-light-still-${part}` : 'setup-light-still'}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            width={width}
            height={middle + 131}
        >
            {/* The drawing's middle is 32% of near white on dark, 24% of ink on light. */}
            {part === 'check' ? null : field.map(([step, d]) => <Path key={step} d={d} fill={color} fillOpacity={Number(step) * (dark ? 1 : 0.75)} fillRule="evenodd" />)}
            {part === 'field' ? null : <Path testID="setup-light-check" d={check} fill={color} fillRule="evenodd" />}
        </Svg>
    );
}
