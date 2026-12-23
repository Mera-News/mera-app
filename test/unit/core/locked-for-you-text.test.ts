// The link markup splitter, and the locked For You screen's free button in every locale.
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

describe('meraAiLock.useFree', () => {
  it('covers all 60 locales', () => expect(LOCALES).toHaveLength(60));

  it.each(LOCALES)('%s has its own label', (file) => {
    const label = JSON.parse(readFileSync(join(DIR, file), 'utf8')).meraAiLock?.useFree;
    expect(typeof label).toBe('string');
    expect(label.trim()).not.toBe('');
    if (file !== 'en.json') expect(label).not.toBe("No, I'll use the free version");
  });
});
