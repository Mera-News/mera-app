// The locked For You loop (design canvas "Main", cut to its five strongest captions), as pure data. One clock, in milliseconds, drives
// every element: the screen runs a single Reanimated shared value 0..LOOP_MS and each element asks
// `poseAt(track, clock - delay)` inside its animated style. Stops are percentages of the loop, one
// caption per fifth.
//
// The fast pulses (globe dots, typing dots) use a period that divides LOOP_MS exactly, so
// the loop wrap never makes them jump (the canvas ran them on 1.2 s, 1 s and 1.8 s clocks).
//
// Every function here is a worklet: it runs on the UI thread inside `useAnimatedStyle`.

export const LOOP_MS = 12_000;

/** The clock's resting frame: the For You result, every card with its priority and reason. */
export const STILL_MS = LOOP_MS * 0.75;

/** What an element looks like at one stop. Absent fields take the CSS "none" value. */
export interface Pose {
  /** opacity */
  o?: number;
  /** translateX, points */
  x?: number;
  /** translateY, points */
  y?: number;
  /** scale */
  s?: number;
  /** scaleX, for the reason bar growing from its start edge */
  sx?: number;
  /** width, percent of the parent */
  w?: number;
}

type Stop = readonly [percent: number, pose: Pose];

export interface Track {
  readonly stops: readonly Stop[];
  readonly ease: 'inOut' | 'out';
  /** A pulse repeats on its own period; a scene track spans the whole loop. */
  readonly period?: number;
}

/** CSS `a%,b%{pose}`: the same pose held between two stops. */
function hold(a: number, b: number, pose: Pose): Stop[] {
  return [
    [a, pose],
    [b, pose],
  ];
}

function track(ease: Track['ease'], stops: Stop[], period?: number): Track {
  return { stops, ease, period };
}

/** The bubble shape every chat and caption step shares: in at `a`, held `b` to `c`, out by `d`. */
function pulse(a: number, b: number, c: number, d: number, off: Pose): Track {
  return track('inOut', [...hold(0, a, off), ...hold(b, c, {}), ...hold(d, 100, off)]);
}

const HIDE = { o: 0 } as const;
const RISE = { o: 0, y: 6 } as const;
const CHAT_RISE = { o: 0, y: 8 } as const;

function card(x: number, y0: number, y1: number): Track {
  const spawn = { o: 0, x, y: y0, s: 0.35 };
  return track('inOut', [
    ...hold(0, 48, spawn),
    ...hold(52, 53, { o: 1, x, y: y1, s: 0.35 }),
    ...hold(58, 79, {}),
    ...hold(80, 100, { o: 0 }),
  ]);
}

export const TRACKS = {
  fact: track('inOut', [
    [0, { o: 0, y: -10 }],
    ...hold(1, 24, {}),
    ...hold(30, 100, { o: 0, y: 24, s: 0.25 }),
  ]),
  type0: track('out', [[0, { w: 0 }], ...hold(10, 100, { w: 54.31 })]),
  type1: track('out', [[0, { w: 0 }], ...hold(15, 100, { w: 38.75 })]),
  phone: track('inOut', [...hold(0, 20, { o: 0, s: 0.8 }), ...hold(23, 39, {}), ...hold(40, 100, { o: 0, s: 0.8 })]),
  globe: track('inOut', [...hold(0, 40, { o: 0, s: 0.85 }), ...hold(42, 52, {}), ...hold(55, 100, { o: 0, s: 0.85 })]),
  noise: track('inOut', [...hold(0, 40, { o: 0, y: -30 }), ...hold(43, 47, {}), ...hold(52, 100, { o: 0, y: 26 })]),
  card0: card(-70, 120, 150),
  card1: card(140, 10, 40),
  card2: card(-140, -50, -20),
  card3: card(110, -180, -150),
  pri: track('inOut', [...hold(0, 60, HIDE), ...hold(62, 79, {}), ...hold(80, 100, HIDE)]),
  why: track('inOut', [...hold(0, 63, { o: 0, sx: 0.2 }), ...hold(66, 79, {}), ...hold(80, 100, { o: 0, sx: 0.2 })]),
  chat: pulse(80, 81, 99, 100, CHAT_RISE),
  // Fast pulses: one cycle per `period`.
  dot: track('inOut', [[0, { s: 0.6, o: 0.5 }], [50, { s: 1.5, o: 1 }], [100, { s: 0.6, o: 0.5 }]], LOOP_MS / 10),
  cdots: track('inOut', [[0, { o: 0.3, y: 0 }], [50, { o: 1, y: -3 }], [100, { o: 0.3, y: 0 }]], LOOP_MS / 12),
} as const satisfies Record<string, Track>;

export type TrackId = keyof typeof TRACKS;

function mix(a: number, b: number, k: number): number {
  'worklet';
  return a + (b - a) * k;
}

/**
 * The pose of `track` at `ms` on its clock (wraps; negative and long times are fine). Segments ease
 * like the canvas's `ease-in-out` (smoothstep) or `ease-out`.
 */
export function poseAt(t: Track, ms: number, periodOverride?: number): Required<Pose> {
  'worklet';
  const period = periodOverride ?? t.period ?? LOOP_MS;
  const wrapped = ((ms % period) + period) % period;
  const pct = (wrapped / period) * 100;
  const stops = t.stops;
  let i = 0;
  while (i < stops.length - 2 && stops[i + 1][0] <= pct) i++;
  const from = stops[i];
  const to = stops[i + 1] ?? from;
  const span = to[0] - from[0];
  const lin = span > 0 ? Math.min(1, Math.max(0, (pct - from[0]) / span)) : 0;
  const k = t.ease === 'out' ? 1 - (1 - lin) * (1 - lin) : lin * lin * (3 - 2 * lin);
  const a = from[1];
  const b = to[1];
  return {
    o: mix(a.o ?? 1, b.o ?? 1, k),
    x: mix(a.x ?? 0, b.x ?? 0, k),
    y: mix(a.y ?? 0, b.y ?? 0, k),
    s: mix(a.s ?? 1, b.s ?? 1, k),
    sx: mix(a.sx ?? 1, b.sx ?? 1, k),
    w: mix(a.w ?? 0, b.w ?? 0, k),
  };
}

// ── Narration ──

/** `in` to `holdFrom` fades up, `holdFrom` to `holdTo` is read, `holdTo` to `out` fades away (percent of the loop). */
export interface Caption {
  readonly key: CaptionKey;
  readonly track: Track;
}

const CAPTION_STEPS = [
  ['meraAiLock.cap0', 0, 1, 19, 20],
  ['meraAiLock.cap1', 20, 21, 39, 40],
  ['meraAiLock.cap5', 40, 41, 59, 60],
  ['meraAiLock.cap7', 60, 61, 79, 80],
  ['meraAiLock.cap10', 80, 81, 99, 100],
] as const;

export type CaptionKey = (typeof CAPTION_STEPS)[number][0];

export const CAPTIONS: readonly Caption[] = CAPTION_STEPS.map(([key, a, b, c, d]) => ({
  key,
  track: pulse(a, b, c, d, RISE),
}));

export function captionAt(c: Caption, ms: number): Required<Pose> {
  'worklet';
  return poseAt(c.track, ms);
}

/** The captions mostly on screen at `ms` (opacity above one half). Tests and the held frame use it. */
export function visibleCaptionKeys(ms: number): CaptionKey[] {
  return CAPTIONS.filter((c) => poseAt(c.track, ms).o > 0.5).map((c) => c.key);
}
