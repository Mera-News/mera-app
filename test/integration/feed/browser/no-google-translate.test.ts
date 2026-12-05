// Page translation runs on the phone. Google Translate is only the article page's: its button for a language
// this phone cannot translate, and its ••• item (owner). One builder, one caller, never a fallback in the browser.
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

  it('is built in one place and opened only from the article read block', () => {
    const hits = files.filter((f) => /translate\.google\.com|translate\.goog|buildGoogleTranslateUrl/.test(readFileSync(f, 'utf8')));
    expect(hits.map((f) => f.slice(ROOT.length + 1)).sort()).toEqual([
      'components/custom/news-detail/ReadTranslateActions.tsx',
      'lib/translation-service.ts',
    ]);
  });
});
