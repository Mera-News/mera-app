import { growMenu, menuTop } from '@/components/custom/nav/menu-placement';

const base = {
  chipHeight: 34,
  panelHeight: 142,
  windowHeight: 874,
  safeTop: 62,
  safeBottom: 34,
  gap: 6,
};

describe('menuTop', () => {
  it('opens under the chip when it fits', () => {
    expect(menuTop({ ...base, chipTop: 120 })).toBe(160);
  });

  it('opens above the chip near the bottom (Related sort at y 716)', () => {
    expect(menuTop({ ...base, chipTop: 716 })).toBe(716 - 6 - 142);
  });

  it('uses the last point that still fits below, exactly', () => {
    const chipTop = 874 - 34 - 142 - 6 - 34;
    expect(menuTop({ ...base, chipTop })).toBe(chipTop + 34 + 6);
  });

  it('clamps inside the safe area when it fits neither way', () => {
    const tall = { ...base, panelHeight: 700 };
    const top = menuTop({ ...tall, chipTop: 300 });
    expect(top).toBeGreaterThanOrEqual(62);
    expect(top + 700).toBeLessThanOrEqual(874 - 34);
  });

  it('pins to the safe top when the panel is taller than the safe area', () => {
    expect(menuTop({ ...base, panelHeight: 900, chipTop: 300 })).toBe(62);
  });
});

describe('growMenu', () => {
  const at = {
    pill: { x: 250, y: 300, width: 120, height: 34 },
    menu: { width: 180, height: 184 },
    rowCenter: 26,
    fromLeft: false,
    outset: 5,
    window: { width: 390, height: 844 },
    insets: { top: 59, bottom: 34, left: 0, right: 0 },
  };
  const rowOn = (r: ReturnType<typeof growMenu>, rowCenter: number) => r.y + rowCenter - r.scroll;

  it.each([26, 70, 114, 158])('keeps the current row on the pill (row centre %d)', (rowCenter) => {
    const r = growMenu({ ...at, rowCenter });
    expect(rowOn(r, rowCenter)).toBe(317);
    expect(r).toMatchObject({ width: 180, height: 184, scroll: 0 });
  });

  it('hangs from the end edge, or from the start edge', () => {
    expect(growMenu(at).x + 180).toBe(375);
    expect(growMenu({ ...at, fromLeft: true, pill: { ...at.pill, x: 40 } })).toMatchObject({ x: 35 });
  });

  it('opens towards the side with room, inside the safe area', () => {
    const low = growMenu({ ...at, pill: { ...at.pill, y: 770 } });
    expect(low.y + low.height).toBe(844 - 34 - 8);
    const high = growMenu({ ...at, rowCenter: 158, pill: { ...at.pill, y: 62 } });
    expect(high.y).toBe(59 + 8);
  });

  it('scrolls when it is taller than the screen, with the current row still near the pill', () => {
    const r = growMenu({ ...at, menu: { width: 180, height: 1200 }, rowCenter: 600 });
    expect(r.y).toBe(67);
    expect(r.height).toBe(844 - 34 - 8 - 67);
    expect(rowOn(r, 600)).toBe(317);
  });

  it('stays on a 320pt phone', () => {
    const r = growMenu({ ...at, fromLeft: true, pill: { x: 150, y: 300, width: 120, height: 34 }, menu: { width: 280, height: 184 }, window: { width: 320, height: 568 } });
    expect(r.x).toBe(320 - 8 - 280);
  });
});
