// Where the light of the empty mark is at a moment: it wanders, and now and then reaches for the far corner
// and draws back. The periods share no common multiple a reader could wait for, so it never comes round again.
const TURN = 2 * Math.PI;

function wave(t: number, period: number, phase: number): number {
    'worklet';
    return Math.sin((TURN / period) * t + phase);
}

/** One short swell of `width` seconds, every `period`. */
function swell(t: number, period: number, at: number, width: number): number {
    'worklet';
    const d = t - at - period * Math.round((t - at) / period);
    return Math.exp(-(d * d) / (width * width));
}

export interface EmptyMarkPose {
    /** Degrees from upright. */
    readonly angle: number;
    readonly scale: number;
    readonly opacity: number;
}

export function emptyMarkPose(seconds: number): EmptyMarkPose {
    'worklet';
    const t = seconds;
    const drift = 0.6 * wave(t, 24.1, 3.5) + 0.7 * wave(t, 12.7, 5.6) + 0.3 * wave(t, 7.9, 2);
    const angle = 33 * Math.tanh(1.5 * drift) + 1.6 * wave(t, 3.47, 1);
    // Only near upright is there room to reach: leaning, a longer cone would cross the frame.
    const room = Math.min(1, Math.max(0, 1.25 - Math.abs(angle) / 24));
    return {
        angle,
        scale: 1 + 0.06 * wave(t, 4.07, 2) + room * (0.42 * swell(t, 17.3, 6.6, 0.9) + 0.3 * swell(t, 23.9, 21.2, 1.1)),
        opacity: 0.3 + 0.05 * wave(t, 4.83, 0),
    };
}
