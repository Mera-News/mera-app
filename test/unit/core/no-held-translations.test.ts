// Text captured outside render goes stale on a language switch (the Stories bug's app-text twin).
// Rule: store an i18n key and its params, resolve at render, never store resolved text.
// This sweeps components/ and lib/ for the two shapes that hold resolved text:
//   - `setSomething(t('key'))` (also `setX(flag ? t(..) : ..)`): state holding a translation;
//   - `openChatWith(t(`: chat text staged in a store;
//   - `i18next.t(` / `i18n.t(`: a one-time resolve outside a component.
// BASELINE is a ratchet: known sites per file with the reason each is safe. A file may not gain
// one, and a file that reaches zero must leave the list, so it only ever shrinks.

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');

const BASELINE: Record<string, { count: number; why: string }> = {
  'components/custom/publication-page/add-source-from-link.ts': { count: 4, why: 'resolved into a toast shown at once; a language switch closes open toasts' },
  'components/custom/setup/setup-notice.ts': { count: 1, why: 'resolved into a toast shown at once; a language switch closes open toasts' },
  'components/custom/notifications/notification-actions.ts': { count: 2, why: 'the ended-facts Undo answer, resolved into a toast shown at once; a language switch closes open toasts' },
  'lib/browser/open-site.ts': { count: 1, why: 'resolved into a toast shown at once; a language switch closes open toasts' },
  'lib/intercom.ts': { count: 4, why: 'resolved into a dialog shown at once; a language switch closes open dialogs' },
  'lib/mera-protocol-toolkit/core/downloadService.ts': { count: 6, why: 'text of an OS notification or toast posted once; nothing keeps it' },
  'lib/notification-service.ts': { count: 1, why: 'Android channel name; re-registered on every i18next languageChanged' },
  'lib/ota-notice.ts': { count: 1, why: 'resolved into a toast shown at once; a language switch closes open toasts' },
  'lib/revenuecat.ts': { count: 1, why: 'resolved into a toast shown at once' },
  'lib/toast-manager.ts': { count: 2, why: 'resolved into a toast shown at once; a language switch closes open toasts' },
  'lib/subscription/trial.ts': { count: 2, why: 'text of one scheduled OS notification, resolved when it is scheduled' },
  'lib/translation/notify-all-ready.ts': { count: 1, why: 'text of one OS notification' },
};

const HELD = /\bset[A-Z]\w*\(\s*(?:t\(|[\w.!]+\s*\?\s*t\()|\bopenChatWith\(\s*t\(|\bi18n(?:ext)?\.t\(/g;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', '__tests__', 'locales'].includes(e.name)) sourceFiles(p, out);
    } else if (/\.(tsx?|jsx?)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

export function heldTranslations(source: string): number {
  return (source.match(HELD) ?? []).length;
}

describe('text resolved outside render', () => {
  it('detects both shapes', () => {
    expect(heldTranslations("setLoadingMessage(t('chat.loadingModel'))")).toBe(1);
    expect(heldTranslations("setError(\n  isNet ? t('a') : t('b'),\n)")).toBe(1);
    expect(heldTranslations("openChatWith(t('a'), x)")).toBe(1);
    expect(heldTranslations("toast(i18next.t('a'))")).toBe(1);
    expect(heldTranslations("setErrorKey('failedToLoad'); const x = t('a');")).toBe(0);
  });

  it('has no new site beyond the baseline, and the baseline has no stale entry', () => {
    const found: Record<string, number> = {};
    for (const dir of ['components', 'lib']) {
      for (const file of sourceFiles(path.join(ROOT, dir))) {
        const n = heldTranslations(fs.readFileSync(file, 'utf8'));
        if (n > 0) found[path.relative(ROOT, file)] = n;
      }
    }
    const extra = Object.entries(found).filter(([f, n]) => n > (BASELINE[f]?.count ?? 0));
    const stale = Object.entries(BASELINE).filter(([f, b]) => (found[f] ?? 0) < b.count);
    expect({ extra, stale }).toEqual({ extra: [], stale: [] });
  });
});
