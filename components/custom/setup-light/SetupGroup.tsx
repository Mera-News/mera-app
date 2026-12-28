// The Mera AI page's two small groups: the many shapes of the free app, smaller and fainter away from their
// middle, and Mera AI's three coral ones. Decoration only.
import React from 'react';
import Svg, { Path } from 'react-native-svg';

import { placed } from '@/components/custom/auth/first-launch/welcome-film';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

import { KIND, UNIT } from './SetupLightStill';

/** Shapes per row and the shape each row starts with, as drawn: 13.5 apart, rows 14 apart. */
const ROWS = [[7, 1], [8, 2], [9, 0], [8, 2], [7, 1]];
const NEWS: [strength: number, d: string][] = ROWS.flatMap(([count, first], row) =>
    Array.from({ length: count }, (_, i): [number, string] => {
        const dx = (i - (count - 1) / 2) * 13.5;
        const dy = (row - 2) * 14;
        const far = Math.hypot(dx, 1.5 * dy);
        return [0.77 - far * 0.0072, placed(KIND[(first + i) % 4], 64 + dx, 36 + dy, UNIT * (0.86 - far * 0.0067))];
    }),
);
const AI = placed(KIND[0], 20, 6, UNIT) + placed(KIND[2], 7, 24, UNIT) + placed(KIND[1], 33, 24, UNIT);
/** Brighter than the app's crimson on the dark ground, as drawn. */
const CORAL = { dark: '#F07068', light: '#D93A3A' } as const;

export default function SetupGroup({ group }: { group: 'news' | 'ai' }) {
    const mode = useThemeMode();
    const ink = useColors().ink;
    const news = group === 'news';
    return (
        <Svg
            testID={`setup-trial-${group}`}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            width={news ? 128 : 40}
            height={news ? 72 : 30}
        >
            {news ? NEWS.map(([strength, d], i) => <Path key={i} d={d} fill={ink} fillOpacity={strength} fillRule="evenodd" />) : <Path d={AI} fill={CORAL[mode]} fillRule="evenodd" />}
        </Svg>
    );
}
