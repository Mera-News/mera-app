import { emptyMarkPose } from '@/components/custom/explore/empty-mark-pose';

const HOUR = 3600;
const poses = Array.from({ length: HOUR * 30 }, (_, i) => emptyMarkPose(i / 30));

it('the light never crosses the frame, so nothing has to clip it', () => {
    // The frame's half width at a height, both in the logo's units (hexagon 279 to 745 wide, 170 to 854 high).
    const half = (y: number) => (y < 304 ? (233 * (y - 170)) / 134 : y <= 720 ? 233 : (233 * (854 - y)) / 134);
    const outside = poses.filter(({ angle, scale }) => {
        const r = (angle * Math.PI) / 180;
        return [-62, 62].some((s) => {
            const x = (s * Math.cos(r) + 275 * Math.sin(r)) * scale;
            const y = 760 - (275 * Math.cos(r) - s * Math.sin(r)) * scale;
            return Math.abs(x) > half(y) + 12;
        });
    });
    expect(outside).toEqual([]);
});

it('it leans both ways, and reaches now and then', () => {
    expect(Math.min(...poses.map((p) => p.angle))).toBeLessThan(-25);
    expect(Math.max(...poses.map((p) => p.angle))).toBeGreaterThan(25);
    const reaching = poses.filter((p) => p.scale > 1.25).length / poses.length;
    expect(reaching).toBeGreaterThan(0.02);
    expect(reaching).toBeLessThan(0.15);
});

it('no ten seconds of it come back within five minutes', () => {
    const apart = (shift: number) => Math.max(...Array.from({ length: 300 }, (_, i) => Math.abs(poses[i].angle - poses[i + shift].angle)));
    for (let shift = 30 * 5; shift < 30 * 300; shift += 3) expect(apart(shift)).toBeGreaterThan(2);
});
