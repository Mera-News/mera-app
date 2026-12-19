// The locked For You loop (canvas Main), as pure data: every time below is the canvas's own percentage.
import {
  CAPTIONS,
  CHAT_CAPTION_KEYS,
  LOOP_MS,
  STILL_MS,
  TRACKS,
  captionAt,
  poseAt,
  visibleCaptionKeys,
} from '@/components/custom/for-you/locked/locked-timeline';

const at = (pct: number) => (pct / 100) * LOOP_MS;

describe('locked timeline', () => {
  it('loops every 40.1 seconds', () => {
    expect(LOOP_MS).toBe(40_100);
  });

  it('narrates in canvas order, with the encryption line between "on your phone" and the topics', () => {
    expect(CAPTIONS.map((c) => c.key).slice(0, 4)).toEqual([
      'meraAiLock.cap0',
      'meraAiLock.cap1',
      'meraAiLock.capEncrypt',
      'meraAiLock.cap2',
    ]);
    expect(CAPTIONS).toHaveLength(17);
    expect(CHAT_CAPTION_KEYS).toHaveLength(6);
  });

  it('shows at most one caption at a time (the encryption line does not overlap "on your phone")', () => {
    for (let ms = 0; ms < LOOP_MS; ms += 50) {
      const lit = CAPTIONS.filter((c) => captionAt(c, ms).o > 0.02);
      expect(lit.length).toBeLessThanOrEqual(2);
      // Two only mid cross-fade: the sum of their opacities never exceeds one caption's worth by much.
      const sum = lit.reduce((s, c) => s + captionAt(c, ms).o, 0);
      expect(sum).toBeLessThanOrEqual(1.05);
    }
    expect(visibleCaptionKeys(at(13))).toEqual(['meraAiLock.capEncrypt']);
    expect(visibleCaptionKeys(at(8))).toEqual(['meraAiLock.cap1']);
  });

  it('holds a finished frame that shows the For You result and its caption', () => {
    expect(visibleCaptionKeys(STILL_MS)).toEqual(['meraAiLock.cap9']);
    for (const id of ['card0', 'card1', 'card2', 'card3', 'chk0', 'chk3', 'pri', 'why'] as const) {
      expect(poseAt(TRACKS[id], STILL_MS).o).toBe(1);
    }
    expect(poseAt(TRACKS.logo, STILL_MS).o).toBe(0);
  });

  it('types the fact in, then drops it into the phone', () => {
    expect(poseAt(TRACKS.type0, 0).w).toBe(0);
    expect(poseAt(TRACKS.type0, at(3.24)).w).toBeCloseTo(54.31, 5);
    expect(poseAt(TRACKS.fact, at(4)).o).toBe(1);
    expect(poseAt(TRACKS.fact, at(10)).o).toBe(0);
    expect(poseAt(TRACKS.phone, at(7)).o).toBe(1);
    expect(poseAt(TRACKS.enc, at(13)).o).toBe(1);
  });

  it('rains the news in, then ticks the four checks off one by one', () => {
    expect(poseAt(TRACKS.noise, at(33)).o).toBe(1);
    const ticked = [47.5, 48.8, 50, 51.3].map((p, i) => poseAt(TRACKS[`chk${i}` as 'chk0'], at(p)).o);
    expect(ticked[0]).toBeGreaterThan(0);
    const before = [47, 48.6, 49.8, 51].map((p, i) => poseAt(TRACKS[`chk${i}` as 'chk0'], at(p)).o);
    expect(before).toEqual([0, 0, 0, 0]);
  });

  it('interpolates between two stops with an eased curve', () => {
    const mid = poseAt(TRACKS.fact, at(0.5)); // halfway through the 0 to 1% fade-in
    expect(mid.o).toBeCloseTo(0.5, 5);
    expect(mid.y).toBeCloseTo(-5, 5);
  });

  it('is invisible at the loop seam for every scene track, and wraps negative and long times', () => {
    // The checks and the toggle stay "on" until their card or bubble is gone, so they are exempt.
    const exempt = (id: string) => id.startsWith('chk') || id === 'knob' || id === 'knobOn' || id === 'dot' || id === 'cdots' || id === 'chev';
    for (const [id, track] of Object.entries(TRACKS)) {
      if (exempt(id)) continue;
      expect(poseAt(track, LOOP_MS - 0.001).o).toBeCloseTo(poseAt(track, 0).o, 6);
    }
    expect(poseAt(TRACKS.fact, at(4) + LOOP_MS * 3).o).toBe(1);
    expect(poseAt(TRACKS.fact, at(4) - LOOP_MS).o).toBe(1);
  });

  it('keeps the fast pulses on a period that divides the loop, so they never jump at the seam', () => {
    for (const id of ['dot', 'cdots', 'chev'] as const) {
      const period = TRACKS[id].period;
      expect(period).toBeDefined();
      const cycles = LOOP_MS / (period as number);
      expect(cycles).toBeCloseTo(Math.round(cycles), 6);
    }
    const dot = TRACKS.dot;
    expect(poseAt(dot, 0, dot.period).s).toBeCloseTo(0.6, 5);
    expect(poseAt(dot, (dot.period as number) / 2, dot.period).s).toBeCloseTo(1.5, 5);
  });

  it('turns the chat toggle on part way through the second message', () => {
    expect(poseAt(TRACKS.knob, at(72)).x).toBe(0);
    expect(poseAt(TRACKS.knob, at(74)).x).toBe(18);
    expect(poseAt(TRACKS.knobOn, at(74)).o).toBe(1);
  });

  // Reanimated copies a worklet's closure from its BODY: a module constant used only in a default
  // parameter is not captured, and the UI runtime threw "Property 'LOOP_MS' doesn't exist" on device
  // while jest (uncompiled) stayed green.
  it('keeps module constants out of worklet default parameters', () => {
    const src = require('fs').readFileSync(
      require('path').join(__dirname, '../../../components/custom/for-you/locked/locked-timeline.ts'),
      'utf8',
    ) as string;
    expect(src).not.toMatch(/function poseAt\([^)]*=\s*[^)]*LOOP_MS/);
  });
});
