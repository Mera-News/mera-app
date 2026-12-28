// Setup's loop of light (the Mera AI page), made from canvas `Style.dc.html`, column 2, and checked in.
// Run after a change: npx tsx scripts/animations/gen_setup_light.ts
// A grey row has one fill, so Android draws it as one path, and moves as four groups of eight. The lit shapes
// are a second copy of the rows, each in its own group, which comes and goes in one frame as its centre
// crosses an edge of the cone: a shape lights as a whole. Under it a solid patch in the cone's colour covers
// the grey shape, so there is never one over the other.
// Two things iOS's player (Core Animation) does that Android's does not: it caps a fill at 100 before it
// multiplies the group's opacity (so none is part-way or over 100), and it draws a gradient that a child group
// inherits in the child's own coordinates (so the one gradient, the sides' fade, is a layer of its own).
// Check both: .state/wave-dec22/film-light has a player of each.
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

import { FIELD_SHAPES } from '../../components/custom/auth/first-launch/welcome-film';

type Json = Record<string, unknown>;
type Key = [frame: number, value: number[]];

const FPS = 60, SECONDS = 20, OP = FPS * SECONDS;
// 470 wide: 235 from the middle nothing is left to see, so a wider phone needs no more.
const W = 470, H = 120, MID = W / 2, APEX = 110, SHIFT = MID - 201; // the drawing's middle is x 201
const PITCH = 19, COUNT = 32, ROUND = COUNT * PITCH;
/** Whole rounds per loop for each row: within 3% of the drawn speeds. */
const ROUNDS = [11, 11, 12, 14, 14, 13];
const UNIT = 12.4; // a FIELD_SHAPES unit at size 1
const KIND = [3, 0, 1, 2]; // the drawing's hexagon, dot, card, triangle
const HALF = 0.42; // the cone's half width for every point up from the dot
// The drawing fades a shape in over 5 pt at the edge, under a frame at these speeds: lit from half way.
const REACH = 2.5;

// Mirrors lib/theme/tokens (base, ink); the drawing's strengths over them, as solid colours.
const THEMES = {
    dark: { base: '#1F1F1F', grey: '#696969', lit: '#EDEDED', cone: '#353535', dot: '#FFFFFF' },
    light: { base: '#EEEEF2', grey: '#6D6D6F', lit: '#1E1E1E', cone: '#D9D9DD', dot: '#1E1E1E' },
};

const round = (v: number, step = 100) => Math.round(v * step) / step;
const fixed = (v: unknown): Json => ({ a: 0, k: v });
const rgb = (hex: string) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1e4) / 1e4);
const transform = (more?: Json): Json => ({ p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100), ...more });
// A group's transform names only what is not the default: both phones' players fill in the rest.
const group = (it: Json[], more?: Json): Json => ({ ty: 'gr', it: [...it, { ty: 'tr', ...more }] });
const fill = (color: string, rule = 2): Json => ({ ty: 'fl', c: fixed(rgb(color)), o: fixed(100), r: rule }); // 1 nonzero, 2 even-odd

/** The keys that are not already within `slack` of the line between their neighbours. */
function track(keys: Key[], slack: number, step: number): Json {
    const out: Key[] = [];
    keys.forEach((key, n) => {
        const a = out[out.length - 1], c = keys[n + 1];
        const spare = a && c && key[1].every((v, i) => Math.abs(v - a[1][i] - ((c[1][i] - a[1][i]) * (key[0] - a[0])) / (c[0] - a[0])) <= slack);
        if (!spare) out.push(key);
    });
    return { a: 1, k: out.map(([t, s]) => ({ t, s: s.map((v) => round(v, step)) })) };
}

/** One FIELD_SHAPES shape at a place and size, as Lottie paths. */
function paths(kind: number, x: number, y: number, size: number, turnHole = false): Json[] {
    return [...FIELD_SHAPES[kind].matchAll(/M[^M]+/g)].map(([sub], contour) => {
        const v: number[][] = [], i: number[][] = [], o: number[][] = [];
        for (const [, cmd, rest] of sub.matchAll(/([MLCQ])([^MLCQZ]*)/g)) {
            const n = rest.trim().split(/[\s,]+|(?<=\d)(?=-)/).map(Number);
            const p = Array.from({ length: n.length / 2 }, (_, k) => [x + n[2 * k] * size, y + n[2 * k + 1] * size]);
            const to = p[p.length - 1], from = v[v.length - 1] ?? to;
            const q = (at: number[]) => [(2 / 3) * (p[0][0] - at[0]), (2 / 3) * (p[0][1] - at[1])];
            if (cmd === 'C') o[o.length - 1] = [p[0][0] - from[0], p[0][1] - from[1]];
            if (cmd === 'Q') o[o.length - 1] = q(from);
            v.push(to);
            i.push(cmd === 'C' ? [p[1][0] - to[0], p[1][1] - to[1]] : cmd === 'Q' ? q(to) : [0, 0]);
            o.push([0, 0]);
        }
        const points = (list: number[][]) => list.map((pt) => pt.map((n) => round(n, 10)));
        // Turned, the hole winds like the outline: even-odd still leaves it open, nonzero fills it.
        const [at, into, out] = turnHole && contour ? [v.reverse(), o.reverse(), i.reverse()] : [v, i, o];
        return { ty: 'sh', ks: fixed({ c: true, v: points(at), i: points(into), o: points(out) }) };
    });
}

/** The drawing's rows: its random order and its starts. */
const rows = (() => {
    let seed = 23;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    return ROUNDS.map((rounds, row) => {
        const kinds: number[] = [];
        for (let n = 0; n < COUNT; n++) {
            const k = Math.floor(rand() * 4);
            kinds.push(n && k === kinds[n - 1] ? (k + 1) % 4 : k);
        }
        rand(); // the drawn speed, rounded to whole rounds instead
        return { kinds, rounds, y: 12 + row * 16.4, start: rand() * ROUND, speed: (rounds * ROUND) / SECONDS };
    });
})();

type Row = (typeof rows)[number];
const mod = (v: number) => ((v % ROUND) + ROUND) % ROUND;

/** Eight neighbours of a row. They go back a round together, which they can only do out of view. */
const QUARTER = 8, SPAN = (QUARTER - 1) * PITCH, RIGHT = ROUND - 40; // where the last of them comes back to
const quarters = (row: Row) => Array.from({ length: COUNT / QUARTER }, (_, q) => {
    const first = q * QUARTER, last = (first + QUARTER - 1) * PITCH;
    return {
        ...row,
        start: mod(row.start - last), // how far this quarter is into its round at frame 0
        last,
        shapes: Array.from({ length: QUARTER }, (__, j) => ({ at: (first + j) * PITCH, back: SPAN - j * PITCH, kind: KIND[row.kinds[first + j]] })),
    };
});
type Quarter = ReturnType<typeof quarters>[number];

/** A value that follows how far the quarter is into its round, over the whole loop. `bends`: where it turns. */
function alongRound(part: Quarter, bends: number[], value: (run: number) => number[], slack = 0.05, step = 100): Json {
    const keys: Key[] = [];
    for (let k = 0; k <= part.rounds; k++) {
        const from = k === 0 ? part.start : 0, to = k === part.rounds ? part.start : ROUND;
        const begins = k === 0 ? 0 : (k * ROUND - part.start) / part.speed;
        for (const run of [from, ...bends.filter((b) => b > from && b < to).sort((a, b) => a - b), to]) {
            const jump = run === ROUND ? 0.1 : 0; // going back a round: two keys, never at one time
            const frame = round((begins + (run - from) / part.speed) * FPS - jump, 10);
            if (!keys.length || frame > keys[keys.length - 1][0]) keys.push([frame, value(run)]);
        }
    }
    return track(keys, slack, step);
}

const moved = (part: Quarter) => ({ p: alongRound(part, [], (run) => [SHIFT + RIGHT - run - part.last, 0]) });

/** The page's colour over the grey rows, solid at the sides and gone in the middle. */
const fade = (base: string): Json => group([
    { ty: 'rc', p: fixed([MID, H / 2]), s: fixed([W, H]), r: fixed(0) },
    {
        ty: 'gf', t: 1, r: 1, o: fixed(100), s: fixed([0, H / 2]), e: fixed([W, H / 2]),
        // Three colour stops, then their three opacities.
        g: { p: 3, k: fixed([0, ...rgb(base), 0.5, ...rgb(base), 1, ...rgb(base), 0, 1, 0.5, 0, 1, 1]) },
    },
]);

const greyRow = (row: Row, grey: string): Json => group([
    ...quarters(row).map((part) => group(part.shapes.map(({ at, back, kind }) => {
        const x = (run: number) => RIGHT - back - run; // the drawing's x
        return group(paths(kind, 0, 0, UNIT), {
            p: fixed([at, round(row.y)]),
            // Big in the middle, small at the sides: a key where it comes in, at the middle and where it leaves.
            s: alongRound(part, [x(436), x(201), x(-34)], (run) => {
                const size = 100 * (0.38 + 0.72 * 0.62 * Math.max(0, 1 - Math.abs(x(run) - 201) / MID));
                return [size, size];
                // 3% of a size is under half a point, and it is only met out at the sides.
            }, 3, 1),
        });
    }), moved(part))),
    fill(grey),
]);

/** The cone's lean, keyed every 0.2 s: the drawn swing, 5 s there and back. */
const EVERY = 12;
const LEANS = Array.from({ length: OP / EVERY + 1 }, (_, n) => 1.12 * Math.sin(((n * EVERY) / FPS) * ((2 * Math.PI) / 5) + 0.1));
/** As the player draws it between those keys. */
const leanAt = (frame: number) => {
    const n = Math.min(Math.floor(frame / EVERY), LEANS.length - 2);
    return LEANS[n] + (LEANS[n + 1] - LEANS[n]) * (frame / EVERY - n);
};

/** 100 while a shape's centre is in the cone, else 0, over the loop: held keys where that changes. */
function lighting(part: Quarter, back: number, y: number): { t: number; s: number; h: 1 }[] {
    const up = APEX - y;
    const lit = (frame: number) => {
        const x = RIGHT - back - mod(part.start + (part.speed * frame) / FPS);
        return Math.abs(x - 201 - up * leanAt(frame)) <= HALF * up + REACH ? 100 : 0;
    };
    const keys = [{ t: 0, s: lit(0), h: 1 as const }]; // a bare number: both players take it
    for (let t = 1; t < OP; t++) if (lit(t) !== keys[keys.length - 1].s) keys.push({ t, s: lit(t), h: 1 });
    keys.push({ t: OP, s: keys[0].s, h: 1 });
    return keys;
}

const litRow = (row: Row, color: string, cone: string): Json => group(quarters(row).map((part) => group(part.shapes.flatMap(({ at, back, kind }) => {
    const keys = lighting(part, back, row.y);
    if (keys.every(({ s }) => s === 0)) return []; // never in the cone
    return [group(
        [...paths(kind, at, row.y, UNIT * 1.1, true), fill(color), fill(cone, 1)],
        { o: { a: 1, k: keys } },
    )];
}), moved(part))));

/** The cone: from the dot upwards, the same width to each side of its lean. A tenth of the dot's colour, which
 *  over the page is the patch's `cone`. */
const coneShape = (color: string): Json => group([{
    ty: 'sh',
    ks: {
        a: 1,
        k: LEANS.map((lean, n) => {
            const v = [[MID, APEX], [MID + APEX * (lean - HALF), 0], [MID + APEX * (lean + HALF), 0]].map((p) => p.map((c) => round(c)));
            const flat = v.map(() => [0, 0]);
            return { t: n * EVERY, s: [{ c: true, v, i: flat, o: flat }] };
        }),
    },
}, { ...fill(color), o: fixed(10) }]);

function light(theme: (typeof THEMES)['dark']): Json {
    const layer = (nm: string, shapes: Json[], more?: Json): Json => ({ ty: 4, nm, ks: transform(), shapes, ip: 0, op: OP, st: 0, bm: 0, ...more });
    const dot = group([{ ty: 'el', p: fixed([MID, APEX]), s: fixed([10, 10]) }, fill(theme.dot)]);
    return {
        v: '5.7.0', fr: FPS, ip: 0, op: OP, w: W, h: H, assets: [],
        // Top first. Every layer needs its own number: Android's player keeps them by it.
        layers: [
            layer('dot', [dot]),
            layer('lit', rows.map((row) => litRow(row, theme.lit, theme.cone))),
            layer('cone', [coneShape(theme.dot)]),
            layer('fade', [fade(theme.base)]),
            layer('grey', rows.map((row) => greyRow(row, theme.grey))),
        ].map((l, n) => ({ ...l, ind: n + 1 })),
    };
}

const out = join(__dirname, '../../assets/animations/setup-light');
mkdirSync(out, { recursive: true });
for (const [mode, theme] of Object.entries(THEMES)) {
    const json = JSON.stringify(light(theme));
    writeFileSync(join(out, `${mode}.json`), json);
    console.log(mode, json.length, 'bytes');
}
