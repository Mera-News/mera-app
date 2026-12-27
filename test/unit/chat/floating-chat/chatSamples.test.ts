import { sampleProfile, STARTERS, SUBJECTS } from '@/components/custom/floating-chat/chat-samples';

describe('chat samples', () => {
  it('a profile is six different About me starts, each with an ending', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 300; seed++) {
      const p = sampleProfile(seed);
      expect(new Set(p.map((l) => l.start)).size).toBe(6);
      p.forEach((l) => {
        expect('abcd').toContain(l.end);
        seen.add(l.start);
      });
    }
    expect(seen.size).toBe(STARTERS.length);
  });

  it('has the three subject starts beside the everyday ones', () => {
    expect(STARTERS).toEqual(expect.arrayContaining(['travel', 'commute', 'study', ...SUBJECTS]));
  });

  it('the same seed gives the same sample, and seeds vary it', () => {
    expect(sampleProfile(42)).toEqual(sampleProfile(42));
    const distinct = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(sampleProfile(i * 97))));
    expect(distinct.size).toBeGreaterThan(15);
  });
});
