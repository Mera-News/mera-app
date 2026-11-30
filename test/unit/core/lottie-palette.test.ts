import { lottiePalette } from '@/lib/theme/lottie-palette';

const colors = { accentMark: '#D93A3A', ink: '#1F1F1F' };
const near = (a: number[], b: number[]) => b.every((x, i) => Math.abs(x - b[i]) < 0.01);

const anim = {
  layers: [
    {
      ks: { s: { a: 0, k: [1, 1, 1] } },
      shapes: [
        { ty: 'fl', c: { a: 0, k: [0.906, 0.541, 0.325, 1] } },
        { ty: 'fl', c: { a: 0, k: [0.9, 0.55, 0.33, 1] } },
        { ty: 'fl', c: { a: 0, k: [1, 1, 1, 1] } },
        { ty: 'fl', c: { a: 0, k: [0.2, 0.4, 0.6, 1] } },
        { ty: 'st', c: { a: 1, k: [{ t: 0, s: [0.906, 0.541, 0.325, 1], e: [1, 1, 1, 1] }, { t: 9, s: [1, 1, 1, 1] }] } },
      ],
    },
  ],
};

describe('lottiePalette', () => {
  const out: any = lottiePalette(anim, colors);
  const shapes = out.layers[0].shapes;

  it('rewrites orange (with tolerance) to accentMark and white to ink, keeping alpha', () => {
    expect(near(shapes[0].c.k, [0.851, 0.227, 0.227])).toBe(true);
    expect(shapes[0].c.k[3]).toBe(1);
    expect(near(shapes[1].c.k, [0.851, 0.227, 0.227])).toBe(true);
    expect(near(shapes[2].c.k, [0.122, 0.122, 0.122])).toBe(true);
    expect(shapes[3].c.k).toEqual([0.2, 0.4, 0.6, 1]);
  });

  it('rewrites keyframed colours but never non-colour 1s', () => {
    expect(near(shapes[4].c.k[0].s, [0.851, 0.227, 0.227])).toBe(true);
    expect(near(shapes[4].c.k[0].e, [0.122, 0.122, 0.122])).toBe(true);
    expect(out.layers[0].ks.s.k).toEqual([1, 1, 1]);
  });

  it('copies, caches per source and theme, and leaves the source alone', () => {
    expect(anim.layers[0].shapes[0].c.k).toEqual([0.906, 0.541, 0.325, 1]);
    expect(lottiePalette(anim, colors)).toBe(out);
    expect(lottiePalette(anim, { accentMark: '#D93A3A', ink: '#E8E8E8' })).not.toBe(out);
  });
});
