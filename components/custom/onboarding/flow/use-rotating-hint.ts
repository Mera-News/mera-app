// The faint hint in an empty blank (Follow, Facts), turning every few seconds while the blank is
// empty. Steady on the first hint only under the system's Reduce Motion (decision 15). Lite keeps it
// turning: Lite stops movement, and a hint swapping its words moves nothing (an older phone is in
// Lite by its memory class, and its blank stayed on the first example). The blank's label never
// changes with it, so a screen reader does not re-announce the field.
import { useEffect, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

export const HINT_ROTATE_MS = 3500;

export function useRotatingHint(hints: readonly string[] | null, active: boolean): string | undefined {
    const reduceMotion = useReducedMotion();
    const [i, setI] = useState(0);
    const count = hints?.length ?? 0;
    useEffect(() => {
        if (reduceMotion || !active || count < 2) return;
        const id = setInterval(() => setI((n) => n + 1), HINT_ROTATE_MS);
        return () => clearInterval(id);
    }, [reduceMotion, active, count]);
    return count ? hints![i % count] : undefined;
}
