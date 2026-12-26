// The welcome film as a Lottie animation, made on the phone from welcome-film's own functions once the page is
// laid out: only then are the title's width and the page's size known, and the pen's way depends on both.
// It holds the tile, the field, the wall, the hexagon, the dot and the light. The line under the title, which
// becomes the button, is the page's own (WelcomeFilm's TitleBar), as it goes by the page's words.
// Units: points. 60 frames a second: the film, then its loop.
import { APEX_Y, HEX_D } from '@/components/custom/mera-logo-geometry';

import {
    cameraAt, during, emptyField, END_MS, fieldAt, fieldFrame, GREY, GRID, IN_OUT, LIT_HOP, LIT_LENGTH, LIT_PATH, LOOK_DEG, lookAt, LOOP_MS, mix, OUT, penAt, penWidth,
    pointAt, REST_MS, routeOf, squircle, TILE, tileHalf, timeAt, WHITE, type Camera, type Route, type Scene, type Segment,
} from './welcome-film';

type Key = [frame: number, value: number[]];
type Json = Record<string, unknown>;
const FPS = 60;
const frameOf = (ms: number) => (ms * FPS) / 1000;
/** The last frame, which is the loop's first again. */
const OP = frameOf(END_MS + LOOP_MS);
// toFixed is ten times slower on a phone.
const round = (v: number, d = 2) => { const p = 10 ** d; return Math.round(v * p) / p; };

/** Which keys to keep: a straight line between two of them gives every one it passes, to within `slack`. A row per number of the value. */
function thin(times: number[], rows: number[][], slack: number): number[] {
    const out = [0], count = times.length, lo: number[] = [], hi: number[] = [];
    for (let from = 0; from < count - 1;) {
        let to = from + 1, open = true;
        rows.forEach((_, c) => { lo[c] = -Infinity; hi[c] = Infinity; });
        for (let n = from + 1; n < count && open; n++) {
            const dt = times[n] - times[from], room = slack / dt;
            let fits = true;
            for (let c = 0; c < rows.length; c++) {
                const row = rows[c], slope = (row[n] - row[from]) / dt;
                let a = lo[c], b = hi[c];
                if (slope < a || slope > b) fits = false;
                if (slope - room > a) lo[c] = a = slope - room;
                if (slope + room < b) hi[c] = b = slope + room;
                if (a > b) open = false;
            }
            if (fits) to = n;
        }
        out.push(to);
        from = to;
    }
    return out;
}
const fixed = (v: number | number[]): Json => ({ a: 0, k: v });
/** An animated value, or a fixed one if it never moves. */
function moving(times: number[], rows: number[][], slack: number, digits: number, twice = false): Json {
    const kept = thin(times, rows, slack), value = (n: number) => (twice ? [rows[0], rows[0]] : rows).map((row) => round(row[n], digits));
    if (kept.every((n) => rows.every((row) => Math.abs(row[n] - row[0]) <= slack / 2))) return fixed(rows.length === 1 && !twice ? value(0)[0] : value(0));
    return { a: 1, k: kept.map((n) => ({ t: round(times[n]), s: value(n) })) };
}
const track = (keys: Key[], slack: number, digits = 2) => moving(keys.map(([t]) => t), keys[0][1].map((_, c) => keys.map(([, v]) => v[c])), slack, digits);
/** A value sampled once a frame over [a, b] ms, both ends included. */
function sampled(a: number, b: number, value: (ms: number) => number[]): Key[] {
    const out: Key[] = [];
    for (let t = a; t < b - 0.01; t += 1000 / FPS) out.push([frameOf(t), value(t)]);
    out.push([frameOf(b), value(b)]);
    return out;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const paint = (ty: 'fl' | 'st', color: Json, more?: Json): Json => ({ ty, c: color, o: fixed(100), ...more });
/** Straight corners from "M x y L x y ..." */
function polyline(d: string, closed = false): Json {
    const v: number[][] = [];
    for (const m of d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
        const p = [Number(m[1]), Number(m[2])], a = v[v.length - 2], b = v[v.length - 1];
        // Straight on from the two before: the corner between them is none.
        if (a && Math.abs((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0])) < 0.02 * Math.hypot(p[0] - a[0], p[1] - a[1]) && (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) > 0) v.pop();
        v.push(p);
    }
    const o = v.map(() => [0, 0]);
    return { ty: 'sh', ks: fixed({ c: closed, v, i: o, o } as never) };
}
function layer(nm: string, shapes: Json[], ks: Json, ip = 0, op = OP, parent?: number): Json {
    return { ty: 4, nm, ks: { o: fixed(100), r: fixed(0), a: fixed([0, 0]), s: fixed([100, 100]), p: fixed([0, 0]), ...ks }, shapes, ip, op, st: 0, bm: 0, ...(parent ? { parent } : null) };
}
const group = (it: Json[], tr?: Json): Json => ({ ty: 'gr', it: [...it, { ty: 'tr', p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100), ...tr }] });

/** The field's four shapes, 10 units to 1. */
const MOTES: Json[][] = (() => {
    const hex = 'M0 -4.67 L3.02 -2.94 L3.02 2.94 L0 4.67 L-3.02 2.94 L-3.02 -2.94';
    const dot = { ty: 'el', p: fixed([0, 0]), s: fixed([6.8, 6.8]) };
    const card = { ty: 'rc', p: fixed([0, 0]), s: fixed([8.4, 5.74]), r: fixed(0.5) };
    return [[dot], [card], [polyline('M0 5 L-3.3 -4.9 L3.3 -4.9', true)], [polyline(hex, true)]];
})();

function* field(s: Scene, r: Route, ink: string): Generator<void, Json[]> {
    const f = emptyField(), n = GRID.kind.length, light = ink.toUpperCase() !== WHITE, rows = () => GRID.kind.map((): number[] => []);
    const x = rows(), y = rows(), size = rows(), alpha = rows(), turn = rows(), tint = GRID.kind.map(() => -1), born = GRID.kind.map(() => -1);
    const times: number[] = [], frames: number[] = [];
    for (let t = 0; t <= END_MS + LOOP_MS; t += t < 4300 ? 50 : t < END_MS ? 100 : 200) times.push(t);
    for (let k = 0; k < times.length; k++) {
        const c = cameraAt(s, times[k]), { y: cy, zoom } = fieldFrame(c);
        fieldAt(s, r, times[k], c, f);
        frames.push(frameOf(times[k]));
        for (let i = 0; i < n; i++) {
            const on = f.size[i] > 0;
            if (on && born[i] < 0) born[i] = k;
            size[i].push(on ? (f.size[i] / zoom) * 10 : 0);
            turn[i].push(on ? (f.turn[i] * 180) / Math.PI : 0);
            // Out of sight it stays where it was.
            alpha[i].push(on ? f.alpha[i] * 100 : k ? alpha[i][k - 1] : 0);
            x[i].push(on ? (f.x[i] - s.cx) / zoom : k ? x[i][k - 1] : 0);
            y[i].push(on ? (f.y[i] - cy) / zoom : k ? y[i][k - 1] : 0);
            // The last moment it is seen on the tile; past it a light page's shapes are ink.
            if (on && f.onTile[i]) tint[i] = frames[k];
        }
        yield;
    }
    const out: Json[] = [], white = rgb(WHITE), dark = rgb(ink);
    for (let i = 0; i < n; i++) {
        yield;
        if (size[i].every((v) => v < 0.5)) continue;
        x[i].fill(x[i][born[i]], 0, born[i]);
        y[i].fill(y[i][born[i]], 0, born[i]);
        const color = !light || tint[i] >= OP ? fixed(white) : tint[i] < 0 ? fixed(dark) : track([[0, white], [tint[i], white], [tint[i] + 0.5, dark], [OP, dark]], 0.001, 3);
        const kind = GRID.kind[i];
        out.push(group([...MOTES[kind], kind % 2 ? paint('st', color, { w: fixed(1.6), lc: 1, lj: 1, ml: 4 }) : paint('fl', color, { r: 1 })], {
            p: moving(frames, [x[i], y[i]], 1.1, 1), s: moving(frames, [size[i]], 6, 0, true), r: kind ? moving(frames, [turn[i]], 9, 0) : fixed(0), o: moving(frames, [alpha[i]], 3, 0),
        }));
    }
    return out;
}

function* lottie(s: Scene, r: Route, ink: string): Generator<void, Json> {
    // The camera stands still from here on.
    const { u } = s, still = 3420;
    const camera = (value: (c: Camera) => number[], slack: number, digits?: number) => track(sampled(0, still, (t) => value(cameraAt(s, t))), slack, digits);
    // The numbers of the first two layers.
    const CAMERA = 1, FIELD = 2;
    const line = (nm: string, d: string, g: { ip: number; op: number; trims: [Json, Json][]; color: Json; width: Json; cap: number }) =>
        layer(nm, g.trims.map(([a, b]) => group([polyline(d), { ty: 'tm', s: a, e: b, o: fixed(0), m: 1 }, paint('st', g.color, { w: g.width, lc: g.cap, lj: 2, ml: 4 })])), {}, g.ip, g.op, CAMERA);

    const icon = (a: number) => track(sampled(a, still, (t) => { const c = cameraAt(s, t); return [penWidth(c) / c.k]; }), 0.3);
    const stroke = (g: Segment, n: number): Json => {
        const t0 = n ? timeAt(r, g.from) : 0, t1 = timeAt(r, g.from + g.length), pct = 100 / g.length, slack = Math.min(3, 60 / g.length);
        const head = sampled(t0, t1, (t) => [Math.min(100, Math.max(0, penAt(r, t) - g.from) * pct)]);
        head[head.length - 1][1] = [100];
        const gone = (v: (w: number) => number): Key[] => (g.gone ? sampled(g.gone[0], g.gone[1], (t) => [v(during(t, g.gone![0], g.gone![1], IN_OUT))]) : []);
        // A trail begins to go before the pen has left it.
        const after = (keys: Key[]) => { const last = keys[keys.length - 1]?.[0] ?? -1; return (k: Key) => k[0] > last; };
        let trims: [Json, Json][];
        if (g.gone && g.kind === 'stub' && !s.rtl) {
            const near = head.map(([t, [v]]): Key => [t, [Math.min(50, v)]]), far = head.map(([t, [v]]): Key => [t, [Math.max(50, v)]]);
            trims = [[fixed(0), track([...near, ...gone((w) => 50 * (1 - w))], slack)], [track([[0, [50]], ...gone((w) => 50 + 50 * w)], slack), track(far, slack)]];
        } else if (g.gone && g.cutAtEnd) trims = [[fixed(0), track([...head, ...gone((w) => 100 * (1 - w)).filter(after(head))], slack)]];
        else trims = [[g.gone ? track(gone((w) => 100 * w), slack) : fixed(0), track(head, slack)]];
        const color = g.greyAt < 1e8 ? track([[frameOf(g.greyAt), rgb(WHITE)], [frameOf(g.greyAt + 460), rgb(GREY)]], 0.001, 3) : fixed(rgb(WHITE));
        const wide = g.kind === 'hex' || g.group > 5;
        return line(g.kind, g.path, { ip: Math.floor(frameOf(t0)), op: g.gone ? Math.ceil(frameOf(g.gone[1])) : OP, trims, color, width: wide ? icon(t0) : fixed(10), cap: 2 });
    };
    // From the top: the hexagon and the trails, then (after the light) the links and stubs over the cards.
    const over: Json[] = [], links: Json[] = [], cards: Json[] = [];
    for (let n = r.segments.length - 1; n >= 0; n--) {
        yield;
        const g = r.segments[n];
        if (g.kind === 'hex') over.unshift(stroke({ ...g, path: hexPath(s.rtl) }, n));
        else if (g.kind === 'trail') over.push(stroke(g, n));
        else if (g.kind === 'card') cards.push(stroke(g, n));
        else if (g.kind !== 'under') links.push(stroke(g, n));
    }

    const up = [REST_MS - 10, REST_MS + 260] as const, fan = [REST_MS + 110, REST_MS + 620] as const, on = [REST_MS + 230, REST_MS + 520] as const;
    const look = (v: (go: number) => number[]) => sampled(END_MS, END_MS + LOOP_MS, (t) => v(lookAt(t)));
    const beam = layer('beam', [group([polyline('M512 760 L450 485 L574 485', true), paint('fl', fixed(rgb(WHITE)), { r: 1 })])], {
        a: fixed([512, APEX_Y]), p: fixed([512, APEX_Y]), r: track(look((go) => [LOOK_DEG * go]), 0.1),
        s: track(sampled(up[0], fan[1], (t) => [100 * mix(0.05, 1, during(t, fan[0], fan[1], OUT)), 100 * during(t, up[0], up[1], OUT)]), 0.5),
        o: track(sampled(fan[0], fan[1], (t) => [100 * mix(1, 0.3, during(t, fan[0], fan[1], OUT))]), 0.5),
    }, Math.floor(frameOf(up[0])), OP, CAMERA);
    const whole = 2 * LIT_LENGTH + LIT_HOP, share = (go: number) => (100 * (LIT_LENGTH + LIT_HOP) * go) / whole;
    const grown = (v: (x: number) => number[], slack: number, digits = 2) => track(sampled(on[0], on[1], (t) => v(during(t, on[0], on[1], OUT))), slack, digits);
    const light = line('light', LIT_PATH, {
        ip: Math.ceil(frameOf(on[0])), op: OP, cap: 1, trims: [[track(look((go) => [share(go)]), 0.05), track(look((go) => [share(go) + (100 * LIT_LENGTH) / whole]), 0.05)]],
        color: grown((x) => rgb(GREY).map((g) => mix(g, 1, x)), 0.01, 3), width: grown((x) => [mix(10, 16, x)], 0.1),
    });
    const dot = layer('dot', [group([{ ty: 'el', p: fixed([0, 0]), s: fixed([32, 32]) }, paint('fl', fixed(rgb(WHITE)), { r: 1 })])], {
        p: track(sampled(0, REST_MS + 20, (t) => pointAt(r, t)), 0.5), s: track(sampled(0, 300, (t) => { const x = 100 * mix(0.3, 1, during(t, 0, 300, OUT)); return [x, x]; }), 1),
    }, 0, OP, CAMERA);
    const tile = layer('tile', [group([curve(squircle(0, 0, 512)), paint('fl', fixed(rgb(TILE)), { r: 1 })])], {
        p: camera((c) => [c.x * u, c.y * u], 0.15), s: camera((c) => { const x = (tileHalf(s, c) / 5.12) * u; return [x, x]; }, 0.05, 3),
    });
    const parent = (ks: Json): Json => ({ ty: 3, nm: 'null', ks: { o: fixed(0), r: fixed(0), a: fixed([0, 0]), ...ks }, ip: 0, op: OP, st: 0, bm: 0 });
    const shapes = yield* field(s, r, ink);
    return {
        v: '5.7.0', fr: FPS, ip: 0, op: OP, w: Math.ceil(s.width * u), h: Math.ceil(s.height * u), assets: [],
        layers: [
            parent({ a: fixed([512, 512]), p: camera((c) => [c.x * u, c.y * u], 0.15), s: camera((c) => [c.k * 100 * u, c.k * 100 * u], 0.05, 3) }),
            parent({
                p: camera((c) => [s.cx * u, fieldFrame(c).y * u], 0.2),
                s: camera((c) => { const z = 100 * u * fieldFrame(c).zoom; return [z, z]; }, 0.1, 3),
            }),
            dot, ...over, light, beam, ...links, ...cards,
            layer('field', shapes, {}, 0, OP, FIELD),
            tile,
            // Every layer needs its own number: Android's player keeps them by it, and leaves out a parent otherwise.
        ].map((l, n) => ({ ...l, ind: n + 1 })),
    };
}
/** squircle's flat list as one closed Lottie path. */
function curve(p: number[]): Json {
    const v: number[][] = [], i: number[][] = [], o: number[][] = [];
    for (let n = 0; n < p.length; n += 20) {
        v.push([p[n], p[n + 1]]);
        i.push([0, 0]);
        for (let j = n + 2; j < n + 20; j += 6) {
            const [x, y] = v[v.length - 1];
            o.push([p[j] - x, p[j + 1] - y]);
            v.push([p[j + 4], p[j + 5]]);
            i.push([p[j + 2] - p[j + 4], p[j + 3] - p[j + 5]]);
        }
        o.push([0, 0]);
    }
    return { ty: 'sh', ks: fixed({ c: true, v, i, o } as never) };
}
/** MeraLogo's hexagon, begun where the pen begins it, and closed. */
function hexPath(rtl: boolean): string {
    const p = [...HEX_D.matchAll(/(\d+) (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    return 'M' + [2, 1, 0, 5, 4, 3, 2].map((n) => `${rtl ? 1024 - p[n][0] : p[n][0]} ${p[n][1]}`).join(' L');
}

export interface Film {
    scene: Scene;
    ink: string;
    /** The pen's times and places while it writes the title. */
    pen: { times: number[]; xs: number[] };
    json: Json;
}

/** One turn of the work. The language list, under which the film is made, answers between two. */
const TURN_MS = 12;

/** Makes the film for this page, a little at a time, and hands it over. Returns how to stop. */
export function makeFilm(scene: Scene, ink: string, done: (film: Film) => void, failed: () => void): () => void {
    let work: Generator<void, Json>, route: Route;
    const turn = () => {
        try {
            const until = performance.now() + TURN_MS;
            if (!work) {
                route = routeOf(scene);
                work = lottie(scene, route, ink);
            }
            for (;;) {
                const step = work.next();
                if (step.done) {
                    const [from, to] = route.under;
                    return done({ scene, ink, pen: { times: route.times.slice(from, to + 1), xs: route.xs.slice(from, to + 1) }, json: step.value });
                }
                if (performance.now() >= until) break;
            }
        } catch {
            return failed();
        }
        timer = setTimeout(turn, 0);
    };
    let timer = setTimeout(turn, 0);
    return () => clearTimeout(timer);
}
