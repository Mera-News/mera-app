// The fragment checker (lib/locales/_generate-fragment.mjs --verify) is what stands between a model's
// translation and the dictionaries. Run as the CLI it is run as: no network, no model call.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(__dirname, '../../../../lib/locales/_generate-fragment.mjs');

// Maltese has one, two, few, many, other.
const en = { feed: { count_one: '{{n}} article', count_other: '{{n}} articles', title: 'Welcome to Mera News' } };
const mt = (withFew: boolean) => ({
  mt: {
    feed: {
      count_one: '{{n}} artiklu',
      count_two: '{{n}} artikli',
      ...(withFew ? { count_few: '{{n}} artikli' } : {}),
      count_many: '{{n}} artikli',
      count_other: '{{n}} artikli',
      title: 'Merħba f\'Mera News',
    },
  },
});

function verify(fragment: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frag-'));
  fs.writeFileSync(path.join(dir, 'frag.json'), JSON.stringify(fragment));
  fs.writeFileSync(path.join(dir, 'en.json'), JSON.stringify(en));
  fs.writeFileSync(path.join(dir, 'brands.json'), JSON.stringify({ mt: { app: 'Mera News', assistant: 'Mera' } }));
  return spawnSync('node', [SCRIPT, '--verify', path.join(dir, 'frag.json'), '--en', path.join(dir, 'en.json'), '--brands', path.join(dir, 'brands.json'), '--locales', 'mt'], { encoding: 'utf8' });
}

describe('fragment checker', () => {
  it('passes a Maltese fragment with every plural form', () => {
    const r = verify(mt(true));
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('fails a Maltese fragment missing the _few form', () => {
    const r = verify(mt(false));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('feed.count_few: missing');
  });

  it('fails a title without the brand form', () => {
    const bad = mt(true);
    bad.mt.feed.title = 'Merħba';
    const r = verify(bad);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('feed.title: brand form');
  });

  it('fails a changed placeholder and a dash', () => {
    const bad = mt(true);
    bad.mt.feed.count_one = '{{count}} artiklu';
    bad.mt.feed.title = "Merħba — Mera News";
    const r = verify(bad);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('count_one');
    expect(r.stderr).toContain('feed.title: contains a dash');
  });
});
