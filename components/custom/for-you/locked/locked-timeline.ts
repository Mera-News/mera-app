// The locked For You loop (design canvas "Main"), as pure data. One clock, in milliseconds, drives
// every element: the screen runs a single Reanimated shared value 0..LOOP_MS and each element asks
// `poseAt(track, clock - delay)` inside its animated style. Every percentage below is the canvas's own
// keyframe stop, so the canvas stays the visual spec.
//
// The fast pulses (globe dots, typing dots, chevrons) use a period that divides LOOP_MS exactly, so
// the loop wrap never makes them jump (the canvas ran them on 1.2 s, 1 s and 1.8 s clocks).
//
// Every function here is a worklet: it runs on the UI thread inside `useAnimatedStyle`.

export const LOOP_MS = 40_100;

/** The frame held under Lite and Reduce Motion: the For You result, every card checked, "all caught up". */
export const STILL_MS = LOOP_MS * 0.55;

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
    ...hold(0, 30.67, spawn),
    ...hold(32.17, 36.66, { o: 1, x, y: y1, s: 0.35 }),
    ...hold(39.15, 56.61, {}),
    ...hold(58.11, 100, { o: 0 }),
  ]);
}

function check(offAt: number, onAt: number): Track {
  return track('out', [...hold(0, offAt, { o: 0, s: 0.3 }), ...hold(onAt, 100, {})]);
}

export const TRACKS = {
  fact: track('inOut', [
    [0, { o: 0, y: -10 }],
    ...hold(1, 7.98, {}),
    ...hold(9.98, 100, { o: 0, y: 24, s: 0.25 }),
  ]),
  type0: track('out', [[0, { w: 0 }], ...hold(3.24, 100, { w: 54.31 })]),
  type1: track('out', [[0, { w: 0 }], ...hold(4.74, 100, { w: 38.75 })]),
  phone: track('inOut', [...hold(0, 5.73, { o: 0, s: 0.8 }), ...hold(6.74, 30.67, {}), ...hold(31.68, 100, { o: 0, s: 0.8 })]),
  enc: track('inOut', [...hold(0, 10.47, { o: 0, s: 0.6 }), ...hold(11.22, 14.96, {}), ...hold(15.71, 100, { o: 0, s: 0.6 })]),
  top: track('inOut', [...hold(0, 15.96, HIDE), ...hold(16.96, 30.67, {}), ...hold(31.68, 100, HIDE)]),
  lat: track('inOut', [...hold(0, 21.2, { o: 0, y: -6 }), ...hold(22.19, 30.67, {}), ...hold(31.68, 100, { o: 0, y: -6 })]),
  globe: track('inOut', [...hold(0, 26.44, { o: 0, s: 0.85 }), ...hold(27.43, 34.16, {}), ...hold(35.16, 100, { o: 0, s: 0.85 })]),
  noise: track('inOut', [...hold(0, 30.67, { o: 0, y: -30 }), ...hold(32.17, 34.91, {}), ...hold(36.66, 100, { o: 0, y: 26 })]),
  card0: card(-70, 120, 150),
  card1: card(140, 10, 40),
  card2: card(-140, -50, -20),
  card3: card(110, -180, -150),
  chk0: check(47.39, 48.14),
  chk1: check(48.63, 49.38),
  chk2: check(49.87, 50.62),
  chk3: check(51.12, 51.87),
  pri: track('inOut', [...hold(0, 37.15, HIDE), ...hold(38.16, 56.61, {}), ...hold(58.11, 100, HIDE)]),
  why: track('inOut', [
    ...hold(0, 42.15, { o: 0, sx: 0.2 }),
    ...hold(43.14, 56.61, {}),
    ...hold(58.11, 100, { o: 0, sx: 0.2 }),
  ]),
  logo: track('inOut', [...hold(0, 58.35, { o: 0, s: 0.7 }), ...hold(59.85, 63.84, {}), ...hold(65.09, 100, { o: 0, s: 0.7 })]),
  chat0: pulse(65.09, 65.96, 69.2, 70.07, CHAT_RISE),
  chat1: pulse(70.07, 70.95, 74.19, 75.06, CHAT_RISE),
  chat2: pulse(75.06, 75.94, 79.18, 80.05, CHAT_RISE),
  chat3: pulse(80.05, 80.92, 84.17, 85.04, CHAT_RISE),
  chat4: pulse(85.04, 85.91, 89.15, 90.02, CHAT_RISE),
  chat5: pulse(90.02, 90.89, 94.14, 95.02, { o: 0, s: 0.85 }),
  chat6: track('inOut', [...hold(0, 95.26, { o: 0, s: 0.7 }), ...hold(96.51, 98.75, {}), [100, { o: 0, s: 0.7 }]]),
  knob: track('inOut', [...hold(0, 72.32, { x: 0 }), ...hold(73.07, 100, { x: 18 })]),
  knobOn: track('inOut', [...hold(0, 72.32, HIDE), ...hold(73.07, 100, {})]),
  // Fast pulses: one cycle per `period`.
  dot: track('inOut', [[0, { s: 0.6, o: 0.5 }], [50, { s: 1.5, o: 1 }], [100, { s: 0.6, o: 0.5 }]], LOOP_MS / 33),
  cdots: track('inOut', [[0, { o: 0.3, y: 0 }], [50, { o: 1, y: -3 }], [100, { o: 0.3, y: 0 }]], LOOP_MS / 40),
  chev: track(
    'inOut',
    [
      [0, { o: 0.15, x: 0 }],
      [30, { o: 1, x: 3 }],
      [60, { o: 0.15, x: 1.71 }],
      [100, { o: 0.15, x: 0 }],
    ],
    LOOP_MS / 22,
  ),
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
  ['meraAiLock.cap0', 0, 0.75, 4.49, 5.24],
  ['meraAiLock.cap1', 5.24, 5.99, 9.72, 10.47],
  ['meraAiLock.capEncrypt', 10.47, 11.22, 14.96, 15.71],
  ['meraAiLock.cap2', 15.71, 16.46, 20.2, 20.95],
  ['meraAiLock.cap3', 20.95, 21.7, 25.44, 26.19],
  ['meraAiLock.cap4', 26.19, 26.93, 30.67, 31.42],
  ['meraAiLock.cap5', 31.42, 32.17, 35.91, 36.66],
  ['meraAiLock.cap6', 36.66, 37.41, 41.14, 41.89],
  ['meraAiLock.cap7', 41.89, 42.64, 46.38, 47.13],
  ['meraAiLock.cap8', 47.13, 47.88, 51.62, 52.37],
  ['meraAiLock.cap9', 52.37, 53.12, 56.85, 57.6],
  ['meraAiLock.cap10', 65.09, 65.84, 69.33, 70.07],
  ['meraAiLock.cap11', 70.07, 70.82, 74.31, 75.06],
  ['meraAiLock.cap12', 75.06, 75.81, 79.3, 80.05],
  ['meraAiLock.cap13', 80.05, 80.8, 84.29, 85.04],
  ['meraAiLock.cap14', 85.04, 85.79, 89.27, 90.02],
  ['meraAiLock.cap15', 90.02, 90.77, 94.27, 95.02],
] as const;

export type CaptionKey = (typeof CAPTION_STEPS)[number][0];

// The canvas lets cap1 fade out until 15.71 (it stayed lit under the encryption line); here it ends
// where its hold plus the usual 0.75 fade ends, so two sentences are never on screen together.
export const CAPTIONS: readonly Caption[] = CAPTION_STEPS.map(([key, a, b, c, d]) => ({
  key,
  track: pulse(a, b, c, d, RISE),
}));

/** The six lines the Mera chat sequence narrates (the For You ones come before). */
export const CHAT_CAPTION_KEYS: readonly CaptionKey[] = CAPTIONS.slice(-6).map((c) => c.key);

export function captionAt(c: Caption, ms: number): Required<Pose> {
  'worklet';
  return poseAt(c.track, ms);
}

/** The captions mostly on screen at `ms` (opacity above one half). Tests and the held frame use it. */
export function visibleCaptionKeys(ms: number): CaptionKey[] {
  return CAPTIONS.filter((c) => poseAt(c.track, ms).o > 0.5).map((c) => c.key);
}
