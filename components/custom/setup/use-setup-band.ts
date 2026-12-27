import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useWindowDimensions, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { reportSetupBand, useSetupStep } from '@/lib/setup/setup-store';

/** Spread on the bright thing. Measures in the window on layout, on a change of window or insets, and while
 *  `active`; clears its report when it stops. */
export function useReportSetupBand(active: boolean) {
    const ref = useRef<ViewInstance>(null);
    const on = useRef(active);
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    // A new question clears the band, so the same thing reports again.
    const step = useSetupStep();

    const onLayout = useCallback(() => {
        if (!on.current) return;
        ref.current?.measureInWindow((_x, top, _width, h) => {
            // The measure answers late: by then the thing may have stopped being the bright one.
            if (on.current && h > 0) reportSetupBand({ top, height: h });
        });
    }, []);

    useLayoutEffect(() => {
        on.current = active;
    }, [active]);

    useEffect(() => {
        if (!active) return undefined;
        onLayout();
        return () => reportSetupBand(null);
    }, [active, onLayout, step, width, height, insets.top, insets.bottom]);

    return { ref, onLayout };
}
