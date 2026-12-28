// A thing setup leaves uncovered: it reports where it stands in the window, and how strongly it is lit.
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { reportSetupHole, useSetupStep, type SetupLevel } from '@/lib/setup/setup-store';
import { subscribeScrollTick } from '@/lib/visibility-tick';

/** Where a page's header ends in the window: a thing scrolled under it is open only below. */
export const SpotTopContext = createContext(0);

interface Spot {
    readonly name: string;
    /** False: not reported. Null: uncovered, with no glow. */
    readonly level: SetupLevel | null | false;
    /** Its corner; absent, half its height. */
    readonly r?: number;
    /** Room left open round it. */
    readonly pad?: number;
}

/** Spread on the thing. Measures on layout, on a change of window or insets, and on a scroll tick. */
export function useSetupSpot({ name, level, r, pad = 0 }: Spot) {
    const ref = useRef<ViewInstance>(null);
    const latest = useRef(level);
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    // A new question clears the holes, so the same thing reports again.
    const step = useSetupStep();
    const on = level !== false;
    const floor = useContext(SpotTopContext);

    const onLayout = useCallback(() => {
        if (latest.current === false) return;
        ref.current?.measureInWindow((x, y, w, h) => {
            // The measure answers late: by then the thing may be covered.
            if (latest.current === false || !(h > 0)) return;
            const top = Math.max(y - pad, floor);
            const all = y + h + pad - top;
            reportSetupHole(name, all > 0 ? { x: x - pad, y: top, w: w + 2 * pad, h: all, r: r ?? h / 2 + pad, level: latest.current } : null);
        });
    }, [name, r, pad, floor]);

    useLayoutEffect(() => {
        latest.current = level;
    }, [level]);
    useEffect(() => {
        if (on) onLayout();
    }, [on, level, onLayout, step, width, height, insets.top, insets.bottom]);
    useEffect(() => {
        if (!on) return undefined;
        const stop = subscribeScrollTick(onLayout);
        return () => {
            stop();
            reportSetupHole(name, null);
        };
    }, [on, name, onLayout]);

    return { ref, onLayout };
}

/** The same as a view round the thing. Outside setup it is a plain view. */
export default function SetupSpot({ style, children, ...spot }: Spot & { readonly style?: StyleProp<ViewStyle>; readonly children?: React.ReactNode }) {
    return (
        <View {...useSetupSpot(spot)} collapsable={false} style={style}>
            {children}
        </View>
    );
}
