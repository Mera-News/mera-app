// The maths of the welcome film: one line leaves a dot, writes the wall of cards, underlines the title,
// draws the hexagon and shrinks into the app icon, inside a field of small shapes on a hexagonal grid.
// Everything is a pure function of time, with no React: the animation (welcome-lottie), the finished
// picture (WelcomeStill) and the page's own words and line (DisclaimerStage) all read the same functions.
//
// Units: "film units", the points of the 402 wide drawing. The page multiplies them by `scene.u`.
// Icon units: the 1024 square of the app icon, the same as MeraLogo's.
import { APEX_Y, CARD_PITCH, CARD_ROWS, DOT, STILL_CARD_COLUMNS } from '@/components/custom/mera-logo-geometry';

/** The film's end, then one seamless loop. */
export const END_MS = 5000;
export const LOOP_MS = 8000;
/** The button and the legal lines answer from here. */
export const BUTTON_MS = 4000;

export const TILE = '#333333';
export const GREY = '#999999';
export const WHITE = '#FFFFFF';

/** The drawing's width, and the room above the title it needs at full size. */
export const DRAWING = { width: 402, height: 430 };

// ── Small worklets ──────────────────────────────────────────────────────────

export function clamp(v: number, a = 0, b = 1): number {
    'worklet';
    return v < a ? a : v > b ? b : v;
}
export function mix(a: number, b: number, t: number): number {
    'worklet';
    return a + (b - a) * t;
}
function smooth(a: number, b: number, x: number): number {
    const v = clamp((x - a) / (b - a));
    return v * v * (3 - 2 * v);
}
function bell(x: number): number {
    return Math.exp(-x * x);
}
type Bezier = readonly [number, number, number, number];
function ease([x1, y1, x2, y2]: Bezier, x: number): number {
    'worklet';
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let a = 0, b = 1, t = 0.5;
    for (let i = 0; i < 20; i++) {
        t = (a + b) / 2;
        if (3 * t * (1 - t) ** 2 * x1 + 3 * t * t * (1 - t) * x2 + t ** 3 < x) a = t;
        else b = t;
    }
    return 3 * t * (1 - t) ** 2 * y1 + 3 * t * t * (1 - t) * y2 + t ** 3;
}
/** How far `t` is through [a, b], eased. */
export function during(t: number, a: number, b: number, curve?: Bezier): number {
    'worklet';
    const x = clamp((t - a) / (b - a));
    return curve ? ease(curve, x) : x;
}

const EASE_A: Bezier = [0.36, 0, 0.25, 1];
const EASE_B: Bezier = [0.5, 0, 0.08, 1];
const SINK: Bezier = [0.55, 0, 0.2, 1];
export const IN_OUT: Bezier = [0.5, 0, 0.2, 1];
export const OUT: Bezier = [0.16, 1, 0.3, 1];
const RING: Bezier = [0.12, 0.42, 0.5, 1];

// ── The timetable (ms) ──────────────────────────────────────────────────────

/** The hexagon closes; the pen comes to rest as the dot. */
export const CLOSE_MS = 2960;
export const REST_MS = 3200;
const ZOOM = [2330, 3400] as const;
const SINK_AT = [CLOSE_MS - 20, BUTTON_MS] as const;
/** The line opens into the button, which is whole when it starts to answer. */
export const OPEN_AT = [BUTTON_MS - 280, BUTTON_MS] as const;

// ── The page ────────────────────────────────────────────────────────────────

/** Zoom at the start, at the wall and as the icon (204 wide); the page y of the wall's and the icon's centre. */
const K0 = 1.5, K1 = 0.75, K2 = 204 / 1024, WALL_Y = 322, ICON_Y = 282;
const FIELD_Y = 425;
/** The first frame's dot, in the middle of the page. */
export const START_DOT = { y: FIELD_Y, r: 16 * 0.3 * K0 };
/** The title's top while the page is still inside the tile, and the room from its box to its line. */
const TITLE_START_TOP = 644, LINE_GAP = 7;

/** Where everything stands on this phone, in film units. */
export interface Scene {
    /** Points per film unit. */
    u: number;
    width: number;
    height: number;
    cx: number;
    safeTop: number;
    rtl: boolean;
    title: { startY: number; y: number; half: number; x: number; width: number };
    button: { y: number; width: number; height: number };
    /** The tile, seen from too close, covers the whole page by this much. */
    cover: number;
}

/** The page as laid out, in points. */
export interface Measured {
    width: number;
    height: number;
    safeTop: number;
    rtl: boolean;
    /** The room above the title. */
    area: number;
    title: { top: number; height: number; width: number };
    button: { top: number; height: number; width: number };
}

export function sceneOf(m: Measured): Scene {
    const u = Math.min(m.width / DRAWING.width, m.area / DRAWING.height);
    const width = m.width / u, height = m.height / u, cx = width / 2;
    const half = m.title.height / 2 / u;
    const line = Math.max(200, m.title.width / u);
    const top = Math.max(450, Math.min(TITLE_START_TOP, height - 60 - 2 * half));
    return {
        u, width, height, cx, safeTop: m.safeTop / u, rtl: m.rtl,
        title: { startY: top + half, y: m.title.top / u + half, half, x: cx - line / 2, width: line },
        button: { y: (m.button.top + m.button.height / 2) / u, width: m.button.width / u, height: m.button.height / u },
        cover: 1.5 * Math.max(1, (height - WALL_Y) / 552, width / 2 / 260),
    };
}

export interface Camera { k: number; x: number; y: number; b: number; q: number }

/** One pure zoom out, in two breaths, that turns the page into the icon. */
export function cameraAt(s: Scene, t: number): Camera {
    'worklet';
    const b = during(t, ZOOM[0], ZOOM[1], EASE_B);
    if (b > 0) {
        const k = Math.exp(mix(Math.log(K1), Math.log(K2), b)), q = (K1 - k) / (K1 - K2);
        return { k, x: s.cx, y: mix(WALL_Y, ICON_Y, q), b, q };
    }
    const k = Math.exp(mix(Math.log(K0), Math.log(K1), during(t, 180, 1150, EASE_A))), q = (K0 - k) / (K0 - K1);
    const x0 = s.cx - ((s.rtl ? 735 : 395) - 512) * K0, y0 = FIELD_Y - (385 - 512) * K0;
    return { k, x: mix(x0, s.cx, q), y: mix(y0, WALL_Y, q), b: 0, q: 0 };
}

/** Half the tile's side on the page. */
export function tileHalf(s: Scene, c: Camera): number {
    'worklet';
    return 512 * c.k * mix(s.cover, 1, c.b);
}

/** The pen's weight on the page: 10 icon units while large, 24 once it is the icon. */
export function penWidth(c: Camera): number {
    'worklet';
    return mix(10 * K1, 24 * K2, c.q);
}

/** The title is this far below its resting place. */
export function titleDrop(s: Scene, c: Camera): number {
    'worklet';
    return (s.title.startY - s.title.y) * (1 - c.q);
}

export interface Bar { x: number; y: number; width: number; height: number }

/** The title's underline, which sinks down the page and uncovers the words on its way to the button. */
export function barAt(s: Scene, c: Camera, t: number, written: number): Bar {
    'worklet';
    const dn = during(t, SINK_AT[0], SINK_AT[1], SINK);
    const full = mix(s.title.width, s.button.width, dn), width = written < 1 ? s.title.width * written : full;
    return {
        x: s.rtl ? s.cx + full / 2 - width : s.cx - full / 2,
        y: mix(s.title.y + titleDrop(s, c) + s.title.half + LINE_GAP, s.button.y, dn),
        width,
        height: penWidth(c),
    };
}
/** The words show only once the line has left the title. */
export function sinking(t: number): boolean {
    'worklet';
    return t > SINK_AT[0];
}

/** The tile's top edge has left the status bar, whose clock is white until then. */
export const STATUS_BAR_CLEAR_MS = 2690;

/** iOS's continuous corner: a start point, then per corner a line and three curves, as a flat list. */
export function squircle(cx: number, cy: number, half: number): number[] {
    const r = 2 * half * 0.2237, out: number[] = [];
    const C = [
        1.528665, 0,
        1.08849296, 0, 0.86840694, 0, 0.63149379, 0.07491139,
        0.37282383, 0.16905956, 0.16905956, 0.37282383, 0.07491139, 0.63149379,
        0, 0.86840694, 0, 1.08849296, 0, 1.528665,
    ];
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < C.length; j += 2) {
            let x = half - C[j] * r, y = -half + C[j + 1] * r;
            for (let n = 0; n < i; n++) { const o = x; x = -y; y = o; }
            out.push(cx + x, cy + y);
        }
    }
    return out;
}

// ── The route: one pen, one polyline, in icon units ─────────────────────────

export type SegmentKind = 'card' | 'link' | 'stub' | 'trail' | 'under' | 'hex';
export interface Segment {
    kind: SegmentKind;
    group: number;
    /** Where it starts on the route, and how long it is. */
    from: number;
    length: number;
    path: string;
    /** It is wiped away over this time. */
    gone: readonly [number, number] | null;
    /** A card turns grey from here. */
    greyAt: number;
    /** The cut is at the segment's end (right to left only). */
    cutAtEnd: boolean;
}
export interface Route {
    xs: number[];
    ys: number[];
    /** Length along the route, and the time the pen gets there, per point. */
    lengths: number[];
    times: number[];
    segments: Segment[];
    /** The stretch under the title: first and last point. */
    under: readonly [number, number];
}

const bisect = (arr: number[], v: number): number => {
    'worklet';
    let a = 0, b = arr.length - 1;
    while (b - a > 1) {
        const m = (a + b) >> 1;
        if (arr[m] <= v) a = m;
        else b = m;
    }
    return a;
};
function lookUp(from: number[], to: number[], v: number): number {
    'worklet';
    const i = bisect(from, v), d = from[i + 1] - from[i];
    return mix(to[i], to[i + 1], d ? clamp((v - from[i]) / d) : 0);
}
/** How far along the route the pen is. */
export function penAt(r: Route, t: number): number {
    return lookUp(r.times, r.lengths, t);
}
/** Where the pen is. */
export function pointAt({ times, xs, ys }: Route, t: number): [number, number] {
    const i = bisect(times, t), d = times[i + 1] - times[i], m = d ? clamp((t - times[i]) / d) : 0;
    return [mix(xs[i], xs[i + 1], m), mix(ys[i], ys[i + 1], m)];
}
/** When the pen gets that far. */
export const timeAt = (r: Route, length: number) => lookUp(r.lengths, r.times, length);
/** How much of the title the pen has uncovered. */
export function writtenAt(s: Scene, pen: { times: number[]; xs: number[] }, t: number): number {
    'worklet';
    const { times, xs } = pen, n = times.length - 1;
    if (t <= times[0]) return 0;
    if (t >= times[n]) return 1;
    const x = (lookUp(times, xs, t) - 512) * K1 + s.cx;
    return clamp((s.rtl ? s.title.x + s.title.width - x : x - s.title.x) / s.title.width);
}

/** The title's line in points, while the page draws it: from the pen's first touch until the button stands there. */
export function lineAt(s: Scene, pen: { times: number[]; xs: number[] }, t: number): (Bar & { opened: number; onTile: boolean }) | null {
    'worklet';
    const written = t < OPEN_AT[1] ? writtenAt(s, pen, t) : 0;
    if (written === 0) return null;
    const c = cameraAt(s, t), bar = barAt(s, c, t, written), opened = during(t, OPEN_AT[0], OPEN_AT[1], OUT);
    return {
        x: bar.x * s.u, y: bar.y * s.u, width: bar.width * s.u, height: mix(bar.height, s.button.height, opened) * s.u,
        opened, onTile: bar.y < c.y + tileHalf(s, c),
    };
}

/** A title of several lines is written one line after the other. */
export function lineWritten(written: number, index: number, count: number): number {
    'worklet';
    return clamp(written * count - index);
}

/** How far, in points, a title line's window slides aside to hide what the pen has not uncovered yet. */
export function titleSlide(s: Scene, written: number): number {
    'worklet';
    if (written >= 1) return 0;
    const { x, width } = s.title;
    return s.u * (s.rtl ? x + width * (1 - written) : x + width * written - s.width);
}

/** The pen draws the wall up to the hexagon's right side; the lit card is the middle one. */
const WALL_CUT = 745;

export function routeOf(s: Scene): Route {
    const { rtl, cx, title } = s;
    const start = [rtl ? 735 : 395, 385];
    const xs: number[] = [], ys: number[] = [], lengths: number[] = [];
    const raw: { kind: SegmentKind; group: number; a: number; b: number; i: number; j: number; cut?: number; row?: number }[] = [];
    let total = 0;
    const mw = (x: number) => (rtl ? 1130 - x : x), mh = (x: number) => (rtl ? 1024 - x : x); // mirror about the wall, about the hexagon
    const put = (x: number, y: number) => {
        const n = xs.length - 1;
        if (n >= 0) {
            const d = Math.hypot(x - xs[n], y - ys[n]);
            if (d < 1e-6) return;
            total += d;
        }
        xs.push(x);
        ys.push(y);
        lengths.push(total);
    };
    const seg = (kind: SegmentKind, group: number, draw: () => void) => {
        const a = total, i = Math.max(0, xs.length - 1);
        draw();
        return raw.push({ kind, group, a, b: total, i, j: xs.length - 1 }) - 1;
    };
    const line = (x: number, y: number) => {
        const x0 = xs[xs.length - 1], y0 = ys[ys.length - 1], n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 4));
        for (let i = 1; i <= n; i++) put(mix(x0, x, i / n), mix(y0, y, i / n));
    };
    const curve = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
        const x0 = xs[xs.length - 1], y0 = ys[ys.length - 1];
        for (let i = 1; i <= 40; i++) {
            const t = i / 40, v = 1 - t;
            put(v * v * v * x0 + 3 * v * v * t * x1 + 3 * v * t * t * x2 + t * t * t * x3, v * v * v * y0 + 3 * v * v * t * y1 + 3 * v * t * t * y2 + t * t * t * y3);
        }
    };
    const arc = (x: number, y: number, r: number, a0: number, a1: number) => {
        for (let i = 1; i <= 10; i++) {
            const a = (mix(a0, a1, i / 10) * Math.PI) / 180;
            put(mw(x + r * Math.cos(a)), y + r * Math.sin(a));
        }
    };
    const wall = (x: number, y: number) => line(mw(x), y);

    put(start[0], start[1]);
    seg('trail', 0, () => curve(start[0], 470, mw(320), 492, mw(320), 426));
    CARD_ROWS.forEach((y, r) => {
        const b = y + 110, g = r + 1, cols = STILL_CARD_COLUMNS, links: number[] = [];
        const cut = rtl ? 1130 - WALL_CUT : WALL_CUT; // the hexagon's right side, in this route's own direction
        const isCut = (c: number) => (rtl ? cols[2 - c] : cols[c]) === cols[2];
        const stub = (draw: () => void) => { raw[seg('stub', g, draw)].row = r; };
        cols.forEach((x, c) => {
            const up = () => { wall(x, y + 14); arc(x + 14, y + 14, 14, 180, 270); };
            const down = () => { arc(x + 136, y + 14, 14, 270, 360); wall(x + 150, b - 14); };
            if (!isCut(c)) seg('card', g, () => { up(); wall(x + 136, y); down(); });
            else if (!rtl) seg('card', g, () => { up(); wall(cut, y); });
            else {
                stub(() => { up(); wall(cut, y); });
                seg('card', g, () => { wall(x + 136, y); down(); });
            }
            if (c < 2) links.push(seg('link', g, () => arc(x + 160, b - 14, 10, 180, 0)));
            else if (!rtl) stub(() => { wall(x + 136, y); down(); arc(x + 136, b - 14, 14, 0, 90); wall(cut, b); });
        });
        for (let c = 2; c >= 0; c--) {
            const x = cols[c];
            const left = () => { wall(x + 14, b); arc(x + 14, b - 14, 14, 90, 180); };
            if (!isCut(c)) seg('card', g, () => { arc(x + 136, b - 14, 14, 0, 90); left(); });
            else if (rtl) {
                seg('card', g, () => { arc(x + 136, b - 14, 14, 0, 90); wall(cut, b); });
                stub(left);
            } else seg('card', g, left);
            if (c > 0) {
                const back = seg('link', g, () => arc(x - 10, b - 14, 10, 0, -180));
                raw[links[c - 1]].cut = back;
                raw[back].cut = back;
            }
        }
        if (r < 2) seg('trail', g + 0.5, () => {
            curve(mw(320), b - 52, mw(278), b - 52, mw(278), b - 4);
            curve(mw(278), b + 60, mw(278), b + 149, mw(299), b + 149);
            curve(mw(313), b + 149, mw(320), b + 138, mw(320), b + 121);
        });
    });
    // Out of the wall, under the title, up into the hexagon. The camera is still here, so page points are fixed icon points.
    const U = (y: number) => (y - WALL_Y) / K1 + 512, V = (x: number) => mh((x - cx) / K1 + 512);
    const x0 = title.x, x1 = title.x + title.width, lineY = U(title.startY + title.half + LINE_GAP);
    const out = Math.min(cx - 185, x0 - 14), far = Math.min(cx - 197, x0 - 26);
    seg('trail', 4, () => {
        curve(mw(320), 655, V(out), 650, V(out), U(560));
        curve(V(out), U(640), V(far), lineY, V(x0), lineY);
    });
    const under = raw[seg('under', 4, () => line(V(x1), lineY))];
    seg('trail', 5, () => curve(V(x1 + 46), lineY, mh(745), U(640), mh(745), 720));
    const hex = raw[seg('hex', 5, () => {
        for (const [x, y] of [[745, 304], [512, 170], [279, 304], [279, 720], [512, 854], [745, 720]]) line(mh(x), y);
    })];
    seg('trail', 6, () => curve(mh(700), 746, mh(620), 748, DOT.x, DOT.y));

    const times = timesOf(xs, ys, lengths, raw);
    const at = (length: number) => lookUp(lengths, times, length);
    // The hexagon's side pulls the wall's loose ends in as the pen passes them.
    const sideAt = (y: number) => {
        for (let i = hex.i; i <= hex.j; i++) if (Math.abs(xs[i] - 745) < 0.5 && Math.abs(ys[i] - y) < 3) return times[i];
        return 0;
    };
    const rowDone = [1, 2, 3].map((g) => Math.max(...raw.filter((p) => p.group === g).map((p) => at(p.b))));
    const segments = raw.map((p, n): Segment => {
        const t0 = at(p.a), t1 = at(p.b);
        let gone: Segment['gone'] = null;
        if (p.kind === 'link') gone = [at(raw[p.cut!].b) + 40, at(raw[p.cut!].b) + 200];
        if (p.kind === 'trail') gone = n === raw.length - 1 ? [t0 + 60, t1 + 60] : [t0 + (p.group === 5 ? 50 : (t1 - t0) * 0.35 + 90), t1 + 190];
        if (p.kind === 'stub') { const side = sideAt(CARD_ROWS[p.row!] + 55); gone = [side - 30, side + 130]; }
        const points = [];
        for (let i = p.i; i <= p.j; i++) points.push(`${xs[i].toFixed(2)} ${ys[i].toFixed(2)}`);
        return {
            kind: p.kind, group: p.group, from: p.a, length: p.b - p.a, gone,
            path: 'M' + points.join('L'),
            greyAt: p.kind === 'card' || p.kind === 'stub' ? rowDone[p.group - 1] + 60 : 1e9,
            cutAtEnd: rtl && Math.abs(xs[p.i] - WALL_CUT) < 1,
        };
    });
    return { xs, ys, lengths, times, segments, under: [under.i, under.j] };
}

/** The skater: slow into corners, fast on the straights, never a jump in speed, each part done on time. */
function timesOf(xs: number[], ys: number[], lengths: number[], segs: { group: number; b: number }[]): number[] {
    const N = xs.length, speed = new Array<number>(N), times = new Array<number>(N).fill(0);
    const dir = xs.map((_, i) => {
        const q = Math.min(N - 1, i + 1), o = Math.max(0, i - 1);
        return Math.atan2(ys[q] - ys[o], xs[q] - xs[o]);
    });
    const turns = dir.map((d, i) => { const e = (dir[i + 1] ?? d) - d; return Math.abs(Math.atan2(Math.sin(e), Math.cos(e))); });
    for (let i = 0, j0 = 0, j1 = 0; i < N; i++) {
        let turn = 0;
        while (lengths[i] - lengths[j0] > 24) j0++;
        while (j1 < N - 1 && lengths[j1] - lengths[i] < 24) j1++;
        for (let j = j0; j < j1; j++) turn += turns[j];
        speed[i] = 1 / (1 + 0.8 * turn);
    }
    speed[0] = 0.06;
    speed[N - 1] = 0.05;
    const A = 0.0045;
    for (let i = 1; i < N; i++) speed[i] = Math.min(speed[i], Math.sqrt(speed[i - 1] ** 2 + 2 * A * (lengths[i] - lengths[i - 1])));
    for (let i = N - 2; i >= 0; i--) speed[i] = Math.min(speed[i], Math.sqrt(speed[i + 1] ** 2 + 2 * A * (lengths[i + 1] - lengths[i])));
    // When each part must be done (ms). Gears are blended over 260 units.
    const T0 = 120, ends = [[0, 330], [1, 1100], [2, 1540], [3, 1870], [4, 2290], [5, CLOSE_MS], [6, REST_MS]], w = 130;
    const lim = ends.map(([g]) => Math.max(...segs.filter((s) => Math.floor(s.group) <= g).map((s) => s.b)));
    const gear = ends.map(() => 5);
    for (let round = 0; round < 24; round++) {
        let t = T0, g = 0;
        const hit: number[] = [];
        times[0] = 0;
        for (let i = 1; i < N; i++) {
            const s = lengths[i];
            while (g < lim.length - 1 && s > lim[g]) g++;
            let m = gear[g];
            if (g < lim.length - 1 && lim[g] - s < w) m = mix(gear[g], gear[g + 1], 0.5 - (0.5 * (lim[g] - s)) / w);
            if (g > 0 && s - lim[g - 1] < w) m = mix(gear[g - 1], gear[g], 0.5 + (0.5 * (s - lim[g - 1])) / w);
            t += (s - lengths[i - 1]) / ((m * (speed[i] + speed[i - 1])) / 2);
            times[i] = t;
            hit[g] = t;
        }
        for (let n = 0; n < ends.length; n++) {
            const want = ends[n][1] - (n ? ends[n - 1][1] : T0), is = hit[n] - (n ? hit[n - 1] : T0);
            gear[n] *= (is / want) ** 0.6;
        }
    }
    return times;
}

// ── The light: one stroke that rounds the middle card and, in the loop, runs on along the line to the next ──

export const LIT_LENGTH = 2 * (122 + 82) + 28 * Math.PI;
export const LIT_HOP = CARD_PITCH - 150;
export const LIT_PATH = (() => {
    const round = (x: number, y: number, left: boolean) => {
        const w = 150, h = 110, r = 14, p: string[] = [];
        const corners = [[x + r, y + r], [x + w - r, y + r], [x + w - r, y + h - r], [x + r, y + h - r]];
        const middle = `${left ? x : x + w} ${y + h / 2}`;
        p.push(middle);
        for (let n = 0; n < 4; n++) {
            const c = (n + (left ? 0 : 2)) % 4;
            for (let i = 0; i <= 8; i++) {
                const a = ((180 + c * 90 + (i * 90) / 8) * Math.PI) / 180;
                p.push(`${(corners[c][0] + r * Math.cos(a)).toFixed(3)} ${(corners[c][1] + r * Math.sin(a)).toFixed(3)}`);
            }
        }
        p.push(middle);
        return p;
    };
    return 'M' + [...round(STILL_CARD_COLUMNS[1], CARD_ROWS[1], true), ...round(STILL_CARD_COLUMNS[0], CARD_ROWS[1], false)].join('L');
})();
/** The loop: 0 the light rests on the middle card, 1 on its neighbour. */
export function lookAt(t: number): number {
    const l = t - END_MS;
    return l > 0 ? during(l, 900, 2700, IN_OUT) - during(l, 4900, 6700, IN_OUT) : 0;
}
export const LOOK_DEG = -26;

// ── The field: parts of the icon on an exact hexagonal grid ─────────────────

// 300 shapes on the page. Closer together means more of them, and Android's player draws each one on the main thread.
const PITCH = 23, FIELD_R = 212, ROW = 0.8660254;
/** One shape of the field, centred on 0 0 and about 1 across: you, a card, a beam, a space of your own. */
export const FIELD_SHAPES = [
    'M0.34 0C0.34 0.1878 0.1878 0.34 0 0.34C-0.1878 0.34 -0.34 0.1878 -0.34 0C-0.34 -0.1878 -0.1878 -0.34 0 -0.34C0.1878 -0.34 0.34 -0.1878 0.34 0Z',
    'M-0.37 -0.367L0.37 -0.367C0.4418 -0.367 0.5 -0.3088 0.5 -0.237L0.5 0.237C0.5 0.3088 0.4418 0.367 0.37 0.367L-0.37 0.367C-0.4418 0.367 -0.5 0.3088 -0.5 0.237L-0.5 -0.237C-0.5 -0.3088 -0.4418 -0.367 -0.37 -0.367Z'
        + 'M-0.31 -0.207L-0.34 -0.177L-0.34 0.177L-0.31 0.207L0.31 0.207L0.34 0.177L0.34 -0.177L0.31 -0.207Z',
    'M0 0.5L-0.32 -0.46Q-0.34 -0.5 -0.29 -0.5L0.29 -0.5Q0.34 -0.5 0.32 -0.46Z',
    'M0 -0.56L0.382 -0.341L0.382 0.341L0 0.56L-0.382 0.341L-0.382 -0.341ZM0 -0.375L-0.222 -0.248L-0.222 0.248L0 0.375L0.222 0.248L0.222 -0.248Z',
];
/** A field shape moved to x, y at a size. */
export const placed = (kind: number, x: number, y: number, size: number) =>
    FIELD_SHAPES[kind].replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${(x + a * size).toFixed(2)} ${(y + b * size).toFixed(2)}`);

interface Grid { x: number[]; y: number[]; kind: number[]; dist: number[]; reach: number; index: number[] }
export const GRID: Grid = (() => {
    const reach = Math.ceil(FIELD_R / PITCH / 0.866), side = 2 * reach + 1;
    const g: Grid = { x: [], y: [], kind: [], dist: [], reach, index: new Array(side * side).fill(-1) };
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
        const x = i + (j & 1 ? 0.5 : 0), y = j * ROW, d = Math.hypot(x, y) * PITCH;
        if (!(i || j) || d >= FIELD_R) continue;
        g.index[(j + reach) * side + i + reach] = g.x.length;
        g.x.push(x);
        g.y.push(y);
        g.dist.push(d / FIELD_R);
        g.kind.push(((((i - (j >> 1)) + j * 3) % 4) + 4) % 4);
    }
    return g;
})();

/** What the field looks like now, one entry per grid place; a size of 0 is not drawn. */
export interface Field { x: number[]; y: number[]; size: number[]; alpha: number[]; turn: number[]; onTile: boolean[]; e: number[]; ex: number[]; ey: number[] }
export function emptyField(): Field {
    const zeros = () => GRID.x.map(() => 0);
    return { x: zeros(), y: zeros(), size: zeros(), alpha: zeros(), turn: zeros(), onTile: GRID.x.map(() => false), e: zeros(), ex: zeros(), ey: zeros() };
}

/** The field's middle on the page, and how far its grid is zoomed in. */
export const fieldFrame = (c: Camera) => ({ y: c.b > 0 ? mix(WALL_Y, ICON_Y, c.q) : mix(FIELD_Y, WALL_Y, c.q), zoom: Math.pow(c.k / K2, 0.35) });

const WAKE = 900, RING_MS = 1250;

/** Writes the field at `t` into `f`. The finished picture has no pen, so it passes no route. */
export function fieldAt(s: Scene, r: Route | null, t: number, c: Camera, f: Field): void {
    const { y: cy, zoom } = fieldFrame(c), P = PITCH * zoom, phase = (2 * Math.PI * t) / LOOP_MS;
    const count = GRID.x.length;
    for (let n = 0; n < count; n++) f.e[n] = 0;

    // Where the pen has just been, on the page as it stands now: the shapes beside it wake.
    if (r && t < REST_MS + WAKE + 15) {
        const { reach, index } = GRID, side = 2 * reach + 1;
        let ax = 0, ay = 0, some = false;
        for (let a = 0; a <= WAKE && t - a >= 0; a += a < 150 ? 15 : 30) {
            if (t - a > REST_MS + 15) continue;
            // Older stretches are wide and faint, so they are taken two at a time.
            const step = a > 150 ? 30 : 15;
            // As bright as this stretch can still be; from here on nobody sees it.
            const old = Math.max(0, a - step), most = Math.exp(-old / 340) * (1 - old / WAKE);
            if (most < 0.02) break;
            const p = pointAt(r, Math.max(120, t - a));
            const bx = c.x + (p[0] - 512) * c.k, by = c.y + (p[1] - 512) * c.k;
            const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
            if (some && l2 > 0.16) {
                const weight = Math.min(1, (Math.sqrt(l2) / c.k / 7) * (15 / step));
                // Past this distance a stretch this old adds nothing you can see.
                const far = Math.min(150, 6 + a * 0.1 + 2 * (15 + a * 0.035));
                const j0 = Math.max(-reach, Math.ceil((Math.min(ay, by) - far - cy) / (P * ROW))), j1 = Math.min(reach, Math.floor((Math.max(ay, by) + far - cy) / (P * ROW)));
                for (let j = j0; j <= j1; j++) {
                    const odd = j & 1 ? 0.5 : 0, y = cy + j * ROW * P;
                    const i0 = Math.max(-reach, Math.ceil((Math.min(ax, bx) - far - s.cx) / P - odd)), i1 = Math.min(reach, Math.floor((Math.max(ax, bx) + far - s.cx) / P - odd));
                    for (let i = i0; i <= i1; i++) {
                        const n = index[(j + reach) * side + i + reach];
                        if (n < 0 || weight * most <= f.e[n]) continue;
                        const x = s.cx + (i + odd) * P;
                        const at = clamp(((x - ax) * vx + (y - ay) * vy) / l2);
                        const ox = x - ax - vx * at, oy = y - ay - vy * at, d = Math.sqrt(ox * ox + oy * oy);
                        if (d > far) continue;
                        const age = a - step + step * at;
                        const v = weight * bell((d - 6 - age * 0.1) / (15 + age * 0.035)) * Math.exp(-age / 340) * (1 - age / WAKE);
                        if (v > f.e[n]) { f.e[n] = v; f.ex[n] = ox / (d || 1); f.ey[n] = oy / (d || 1); }
                    }
                }
            }
            if (!some || l2 > 0) { ax = bx; ay = by; }
            some = true;
        }
    }

    const half = tileHalf(s, c), rad = half * 0.5, inside = 1 - smooth(0.62, 0.97, c.b);
    // The birth: the field leans in while the hexagon is drawn, and its closing sends one hexagonal ring out.
    const lean = smooth(CLOSE_MS - 420, CLOSE_MS - 20, t), front = 1 + 6.4 * during(t, CLOSE_MS - 10, CLOSE_MS + RING_MS, RING);
    const born = t > CLOSE_MS - 10 && t < CLOSE_MS + RING_MS, fading = 1 - smooth(4.2, 7.2, front);
    const wake = during(t, 0, 900), beamOn = smooth(REST_MS + 150, REST_MS + 750, t), aim = (LOOK_DEG * lookAt(t) * Math.PI) / 180;
    const ax = c.x, ay = c.y + (APEX_Y - 512) * c.k;
    const room = smooth(1880, 2180, t), ty = s.title.y + titleDrop(s, c) + 5, th = s.title.half, tw = s.title.width / 2;
    for (let n = 0; n < count; n++) {
        f.size[n] = 0;
        let x = s.cx + GRID.x[n] * P, y = cy + GRID.y[n] * P;
        if (x < -30 || x > s.width + 30 || y < -30 || y > s.height + 30) continue;
        // Well under the icon: nothing to see, nothing to work out.
        if (inside === 0 && Math.abs(x - c.x) < half - 30 && Math.abs(y - c.y) < half - 30) continue;
        const dist = GRID.dist[n], hx = Math.abs(x - ax) / c.k, hy = Math.abs(y - c.y) / c.k;
        const h = Math.max(hx / 233, (hy + (hx * 134) / 233) / 342); // 1 on the mark's own hexagon
        let e = f.e[n], ex = f.ex[n], ey = f.ey[n];
        if (t < 900) {
            const dx = x - s.cx, dy = y - FIELD_Y, d = Math.sqrt(dx * dx + dy * dy), v = 0.55 * Math.min(1, t / 90) * bell((d - 20 - wake * 330) / 42) * (1 - wake);
            if (v > e) { e = v; ex = dx / (d || 1); ey = dy / (d || 1); }
        }
        const ring = born ? (bell((h - front) / 0.55) + 0.38 * bell((h - front + 1.5) / 0.45)) * fading : 0;
        const pull = lean > 0 ? lean * (1 - (t > CLOSE_MS - 10 ? smooth(-0.5, 0.3, front - h) : 0)) : 0;
        // The icon's beam goes on, out of the icon, into the field.
        const beam = beamOn > 0 ? beamOn * bell((Math.atan2(x - ax, ay - y) - aim) / 0.25) * (1 - 0.35 * dist) : 0;
        // Quiet life: two slow waves, one out of the icon, one across.
        const br = 0.5 + 0.5 * Math.sin(h * 1.25 - phase) * Math.cos(GRID.x[n] * 0.33 + GRID.y[n] * 0.21 + phase);
        const rx = x - s.cx, ry = y - c.y, away = Math.sqrt(rx * rx + ry * ry) || 1, push = ring * 7 - pull * Math.min(16, away * 0.09);
        x += ex * e * 7 + (rx / away) * push;
        y += ey * e * 7 + (ry / away) * push;
        // It makes room for the tile and for the words, and ends softly by getting smaller.
        const qx = Math.abs(x - c.x) - half + rad, qy = Math.abs(y - c.y) - half + rad, px = Math.max(qx, 0), py = Math.max(qy, 0);
        const sd = Math.sqrt(px * px + py * py) + Math.min(Math.max(qx, qy), 0) - rad, onTile = sd < 0;
        let w = (onTile ? inside * smooth(0, 10, -sd) : smooth(4, 15, sd)) * (1 - smooth(0.7, 1.02, dist));
        if (room > 0) w *= 1 - room * (1 - smooth(th + 2, th + 24, Math.abs(y - ty))) * (1 - smooth(tw + 4, tw + 26, Math.abs(x - s.cx)));
        if (y < s.safeTop) w *= 0.55;
        if (w < 0.02) continue;
        f.x[n] = x;
        f.y[n] = y;
        f.size[n] = Math.min(0.76, 0.33 + 0.2 * br + 0.36 * e + 0.4 * ring + 0.2 * beam) * P * Math.sqrt(w);
        f.alpha[n] = Math.min(0.8, 0.07 + 0.1 * br + 0.44 * e + 0.6 * ring + 0.34 * beam) * w;
        f.turn[n] = ((e * 0.5 + ring) * Math.PI) / 3;
        f.onTile[n] = onTile;
    }
}
