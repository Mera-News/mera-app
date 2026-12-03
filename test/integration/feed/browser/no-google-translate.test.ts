// Page translation runs on the phone: no code path may build a Google Translate URL.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'locales' || n === 'node_modules') return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|js)$/.test(n) ? [p] : [];
  });

describe('Google Translate', () => {
  const files = ['app', 'components', 'lib'].flatMap((d) => walk(join(ROOT, d)));

  it('walks a real source tree', () => expect(files.length).toBeGreaterThan(100));

  it('is never built into a URL', () => {
    const hits = files.filter((f) => /translate\.google\.com|translate\.goog|buildGoogleTranslateUrl/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
