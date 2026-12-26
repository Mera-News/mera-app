import { SAMPLE_LISTS, sampleProfile, sampleStories, STARTERS } from '@/components/custom/floating-chat/chat-samples';

const { STORIES } = SAMPLE_LISTS;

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

  it('the same seed gives the same sample, and seeds vary it', () => {
    expect(sampleProfile(42)).toEqual(sampleProfile(42));
    const distinct = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(sampleProfile(i * 97))));
    expect(distinct.size).toBeGreaterThan(15);
  });

  it('consecutive story samples (seeds 97 apart, as ChatSample steps) change their first line', () => {
    const base = 51234;
    const first = new Set(Array.from({ length: 10 }, (_, i) => sampleStories(base + i * 97)[0]));
    expect(first.size).toBeGreaterThan(6);
  });

  it('stories are five distinct names from the list, with no dash', () => {
    for (let seed = 0; seed < 300; seed++) {
      const s = sampleStories(seed);
      expect(new Set(s).size).toBe(5);
      s.forEach((name) => expect(STORIES).toContain(name));
    }
    STORIES.forEach((line) => expect(line).not.toMatch(/[–—]/));
  });
});
