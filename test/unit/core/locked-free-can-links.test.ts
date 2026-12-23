// Every locale's free-plan line on the locked For You screen keeps its four link phrases: each tag once,
// non-empty, so no locale loses a link. The generator checks the same at translation time.
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { splitTagged } from '@/components/custom/for-you/locked/tagged-text';

const DIR = join(__dirname, '../../../lib/locales');
const LOCALES = readdirSync(DIR).filter((f) => /^[a-z]{2,3}(-[A-Za-z]+)?\.json$/.test(f));

describe('splitTagged', () => {
  it('splits plain and tagged runs in order', () => {
    expect(splitTagged('a <x>b</x> c <y>d</y>')).toEqual([{ text: 'a ' }, { text: 'b', tag: 'x' }, { text: ' c ' }, { text: 'd', tag: 'y' }]);
  });
  it('leaves an unclosed tag as plain text', () => {
    expect(splitTagged('a <x>b')).toEqual([{ text: 'a <x>b' }]);
  });
});

describe('meraAiLock.freeCanLinks', () => {
  it('covers all 60 locales', () => expect(LOCALES).toHaveLength(60));

  it.each(LOCALES)('%s keeps stories, explore, search and saved once each', (file) => {
    const text = JSON.parse(readFileSync(join(DIR, file), 'utf8')).meraAiLock?.freeCanLinks;
    expect(typeof text).toBe('string');
    const tagged = splitTagged(text).filter((r) => r.tag);
    expect(tagged.map((r) => r.tag).sort()).toEqual(['explore', 'saved', 'search', 'stories']);
    for (const r of tagged) expect(r.text.trim()).not.toBe('');
    expect(splitTagged(text).filter((r) => !r.tag).some((r) => /<\/?[a-z]/.test(r.text))).toBe(false);
  });
});

describe('meraAiLock.useFree', () => {
  it.each(LOCALES)('%s has its own label', (file) => {
    const label = JSON.parse(readFileSync(join(DIR, file), 'utf8')).meraAiLock?.useFree;
    expect(typeof label).toBe('string');
    expect(label.trim()).not.toBe('');
    if (file !== 'en.json') expect(label).not.toBe("No, I'll use the free version");
  });
});
