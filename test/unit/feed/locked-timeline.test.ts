// The locked For You loop, as pure data: every time below is a percentage of the loop.
import {
  CAPTIONS,
  LOOP_MS,
  STILL_MS,
  TRACKS,
  captionAt,
  poseAt,
  visibleCaptionKeys,
} from '@/components/custom/for-you/locked/locked-timeline';

const at = (pct: number) => (pct / 100) * LOOP_MS;

describe('locked timeline', () => {
  it('loops every 12 seconds', () => {
    expect(LOOP_MS).toBe(12_000);
  });

  it('narrates the five strongest captions, one per fifth of the loop', () => {
    expect(CAPTIONS.map((c) => c.key)).toEqual(['cap0', 'cap1', 'cap5', 'cap7', 'cap10'].map((k) => `meraAiLock.${k}`));
    for (let i = 0; i < 5; i++) expect(visibleCaptionKeys(at(i * 20 + 10))).toEqual([CAPTIONS[i].key]);
  });

  it('never shows two captions at once', () => {
    for (let ms = 0; ms < LOOP_MS; ms += 50) {
      expect(CAPTIONS.filter((c) => captionAt(c, ms).o > 0.02).length).toBeLessThanOrEqual(1);
    }
  });

  it('rests on the For You result and its caption', () => {
    expect(visibleCaptionKeys(STILL_MS)).toEqual(['meraAiLock.cap7']);
    for (const id of ['card0', 'card1', 'card2', 'card3', 'pri', 'why'] as const) {
      expect(poseAt(TRACKS[id], STILL_MS).o).toBe(1);
    }
    expect(poseAt(TRACKS.chat, STILL_MS).o).toBe(0);
  });

  it('types the fact in, then drops it into the phone', () => {
    expect(poseAt(TRACKS.type0, 0).w).toBe(0);
    expect(poseAt(TRACKS.type0, at(11)).w).toBeCloseTo(54.31, 2);
    expect(poseAt(TRACKS.fact, at(24)).s).toBe(1);
    expect(poseAt(TRACKS.fact, at(30)).o).toBe(0);
    expect(poseAt(TRACKS.phone, at(30)).o).toBe(1);
  });

  it('interpolates between two stops with an eased curve', () => {
    const mid = poseAt(TRACKS.fact, at(0.5)); // halfway through the 0 to 1% fade-in
    expect(mid.o).toBeCloseTo(0.5, 5);
    expect(mid.y).toBeCloseTo(-5, 5);
  });

  it('is invisible at the loop seam for every scene track, and wraps negative and long times', () => {
    const exempt = (id: string) => id === 'dot' || id === 'cdots';
    for (const [id, track] of Object.entries(TRACKS)) {
      if (exempt(id)) continue;
      expect(poseAt(track, LOOP_MS - 0.001).o).toBeCloseTo(poseAt(track, 0).o, 6);
    }
    expect(poseAt(TRACKS.fact, at(12) + LOOP_MS * 3).o).toBe(1);
    expect(poseAt(TRACKS.fact, at(12) - LOOP_MS).o).toBe(1);
  });

  it('keeps the fast pulses on a period that divides the loop, so they never jump at the seam', () => {
    for (const id of ['dot', 'cdots'] as const) {
      const period = TRACKS[id].period;
      expect(period).toBeDefined();
      const cycles = LOOP_MS / (period as number);
      expect(cycles).toBeCloseTo(Math.round(cycles), 6);
    }
    const dot = TRACKS.dot;
    expect(poseAt(dot, 0, dot.period).s).toBeCloseTo(0.6, 5);
    expect(poseAt(dot, (dot.period as number) / 2, dot.period).s).toBeCloseTo(1.5, 5);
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
