import {
  CHIP_MIN_OPACITY,
  CHIP_ROW_INSET,
  chipAt,
  chipOpacity,
  dropIndex,
  edgeDirection,
  landingX,
  revealOffset,
} from '@/components/custom/nav/chip-row';
import { moveItem } from '@/lib/navigation/page-order';

describe('chipOpacity', () => {
  it('leaves every chip the viewport fully shows at full strength, edges included', () => {
    expect(chipOpacity(0, 80, 390)).toBe(1);
    expect(chipOpacity(310, 80, 390)).toBe(1);
    expect(chipOpacity(14, 80, 390)).toBe(1);
  });

  it('fades only a chip the edge cuts, by its visible share', () => {
    expect(chipOpacity(-20, 80, 390)).toBeCloseTo(0.75);
    expect(chipOpacity(350, 80, 390)).toBeCloseTo(0.5);
  });

  it('never fades a cut chip to nothing', () => {
    expect(chipOpacity(-75, 80, 390)).toBe(CHIP_MIN_OPACITY);
    expect(chipOpacity(385, 80, 390)).toBe(CHIP_MIN_OPACITY);
  });
});

describe('revealOffset', () => {
  // Content 700 wide in a 390 viewport.
  it('does not move a row that already shows the chip', () => {
    expect(revealOffset(100, 80, 0, 390, 700)).toBeNull();
    expect(revealOffset(14, 80, 0, 390, 700)).toBeNull();
  });

  it('scrolls just enough to show a chip past either end', () => {
    expect(revealOffset(400, 80, 0, 390, 700)).toBe(400 + 80 + CHIP_ROW_INSET - 390);
    expect(revealOffset(100, 80, 200, 390, 700)).toBe(100 - CHIP_ROW_INSET);
  });

  it('never scrolls past the content, so no blank band opens at either end', () => {
    expect(revealOffset(650, 80, 0, 390, 700)).toBe(310);
    expect(revealOffset(5, 80, 50, 390, 700)).toBe(0);
    expect(revealOffset(300, 80, 0, 390, 300)).toBeNull();
  });
});

describe('dragging a chip', () => {
  /** Chips of these widths in reading order, 8pt apart; right to left they start at the right. */
  const row = (widths: number[], rtl = false) => {
    const total = widths.reduce((a, w) => a + w + 8, 20);
    let at = CHIP_ROW_INSET;
    return widths.map((width) => {
      const x = rtl ? total - at - width : at;
      at += width + 8;
      return { x, width };
    });
  };
  // World, Netherlands, Amsterdam, a long publication name.
  const WIDTHS = [70, 138, 130, 210];

  it('finds the chip under the finger, and none in a gap or past the end', () => {
    const frames = row(WIDTHS);
    expect(chipAt(frames, 20)).toBe(0);
    expect(chipAt(frames, 88)).toBe(-1);
    expect(chipAt(frames, 100)).toBe(1);
    expect(chipAt(frames, 2000)).toBe(-1);
  });

  it.each([false, true])('gives way once the held chip covers half of a neighbour (right to left: %s)', (rtl) => {
    const frames = row(WIDTHS, rtl);
    const on = rtl ? -1 : 1;
    expect(dropIndex(frames, 2, 0, rtl)).toBe(2);
    // Amsterdam back over half of Netherlands (8 + 69), then of World (146 + 8 + 35).
    expect(dropIndex(frames, 2, -76 * on, rtl)).toBe(2);
    expect(dropIndex(frames, 2, -78 * on, rtl)).toBe(1);
    expect(dropIndex(frames, 2, -190 * on, rtl)).toBe(0);
    // Forward over half of the long name (8 + 105).
    expect(dropIndex(frames, 2, 112 * on, rtl)).toBe(2);
    expect(dropIndex(frames, 2, 114 * on, rtl)).toBe(3);
    expect(dropIndex(frames, 0, 5000 * on, rtl)).toBe(3);
  });

  it.each([false, true])('lands exactly where the reordered row puts the chip (right to left: %s)', (rtl) => {
    const frames = row(WIDTHS, rtl);
    for (let from = 0; from < WIDTHS.length; from += 1) {
      for (let to = 0; to < WIDTHS.length; to += 1) {
        expect(landingX(frames, from, to, rtl)).toBe(row(moveItem(WIDTHS, from, to), rtl)[to].x);
      }
    }
  });

  it('scrolls the row only for a finger that moved toward the edge it is near', () => {
    expect(edgeDirection(370, 40, 390)).toBe(1);
    expect(edgeDirection(20, -40, 390)).toBe(-1);
    // Held where it started, or in the middle.
    expect(edgeDirection(370, 0, 390)).toBe(0);
    expect(edgeDirection(370, -40, 390)).toBe(0);
    expect(edgeDirection(200, 40, 390)).toBe(0);
  });
});
