// The faint hint in an empty blank (Follow, Facts), turning every few seconds while the blank is
// empty. Steady on the first hint under Lite and Reduce Motion (decision 15). The blank's label never
// changes with it, so a screen reader does not re-announce the field.
import { useEffect, useState } from 'react';

import { useMotionAllowed } from '@/lib/motion-gate';

export const HINT_ROTATE_MS = 3500;

export function useRotatingHint(hints: readonly string[] | null, active: boolean): string | undefined {
    const motion = useMotionAllowed();
    const [i, setI] = useState(0);
    const count = hints?.length ?? 0;
    useEffect(() => {
        if (!motion || !active || count < 2) return;
        const id = setInterval(() => setI((n) => n + 1), HINT_ROTATE_MS);
        return () => clearInterval(id);
    }, [motion, active, count]);
    return count ? hints![i % count] : undefined;
}
