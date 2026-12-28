// Where each moving part of a state glyph is, as an offset from its still drawing, in the glyph's
// 16 unit grid. Pure worklets; a worklet calls only what is declared above it.

export interface Frame {
    x: number;
    y: number;
    o: number;
}

/** CSS cubic-bezier. Ours, not `Easing.bezierFn`: the jest mock of that one is not a function. */
export function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
    'worklet';
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let u = x;
    for (let i = 0; i < 20; i++) {
        u = (lo + hi) / 2;
        if (3 * u * (1 - u) * (1 - u) * x1 + 3 * u * u * (1 - u) * x2 + u * u * u < x) lo = u;
        else hi = u;
    }
    return 3 * u * (1 - u) * (1 - u) * y1 + 3 * u * u * (1 - u) * y2 + u * u * u;
}

/** How far through `from`..`to` the loop is, 0 to 1. */
function part(p: number, from: number, to: number): number {
    'worklet';
    return Math.min(1, Math.max(0, (p - from) / (to - from)));
}

export const easeOut = (x: number) => {
    'worklet';
    return bezier(0.22, 1, 0.36, 1, x);
};

export const easeInOut = (x: number) => {
    'worklet';
    return bezier(0.65, 0, 0.35, 1, x);
};

/** Where each list line ends. They all start at x 6.6. */
export const LIST_ENDS = [13.6, 11.2, 12.6] as const;

/** `t` is the shared clock; a glyph loop is half of it. */
export function listLine(n: number, t: number): Frame {
    'worklet';
    const p = (t * 2) % 1;
    const length = LIST_ENDS[n] - 6.6 + 0.75;
    const slid = easeOut(part(p, 0.08 + 0.18 * n, 0.28 + 0.18 * n));
    return { x: -length * (1 - slid), y: 0, o: 1 - easeInOut(part(p, 0.86, 0.96)) };
}

/** The round cap at a list line's start, so the clip never shows a cut edge. */
export function listCap(n: number, t: number): Frame {
    'worklet';
    const p = (t * 2) % 1;
    const inO = part(p, 0.04 + 0.18 * n, 0.12 + 0.18 * n);
    return { x: 0, y: 0, o: inO * (1 - easeInOut(part(p, 0.86, 0.96))) };
}

/** The tray's lines are drawn at this y. */
export const TRAY_Y = 6.2;

/** Line `j` of four: a beat is a quarter of the clock, 480 ms of it moving. */
export function trayLine(j: number, t: number): Frame {
    'worklet';
    const beats = (t % 1) * 4;
    const beat = Math.floor(beats);
    const m = easeOut(Math.min(1, (beats - beat) / 0.6));
    const from = (j + beat) % 4;
    const ys = [-1.2, 2.4, 6.2, 10.4];
    const os = [0, 0.5, 1, 1];
    // The one in the tray fades where it is, then waits above, unseen.
    if (from === 3) return { x: 0, y: (m < 1 ? ys[3] : ys[0]) - TRAY_Y, o: 1 - m };
    return { x: 0, y: ys[from] + (ys[from + 1] - ys[from]) * m - TRAY_Y, o: os[from] + (os[from + 1] - os[from]) * m };
}

/** The sheet's line is drawn at y 8 and goes from 5 to 11 and back. */
export function sheetLine(t: number): Frame {
    'worklet';
    const p = (t * 2) % 1;
    return { x: 0, y: -3 + 6 * (easeInOut(part(p, 0.06, 0.44)) - easeInOut(part(p, 0.56, 0.94))), o: 1 };
}

/** The pen is drawn with its tip at 8.6, 13.3. */
export function penTip(t: number): Frame {
    'worklet';
    const p = (t * 2) % 1;
    const across = easeInOut(part(p, 0.1, 0.6)) - easeInOut(part(p, 0.82, 0.98));
    const lifted = easeOut(part(p, 0.6, 0.7)) - easeInOut(part(p, 0.82, 0.98));
    return { x: -6.2 * (1 - across), y: -1.3 * lifted, o: 1 };
}

/** The written line, drawn whole: it follows the tip and fades before the pen is back. */
export function penLine(t: number): Frame {
    'worklet';
    const p = (t * 2) % 1;
    const across = easeInOut(part(p, 0.1, 0.6));
    return { x: -6.2 * (1 - across), y: 0, o: 1 - part(p, 0.84, 0.95) };
}
