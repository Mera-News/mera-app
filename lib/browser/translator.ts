// Builds the page-translation options for the in-app browser from the app's on-device
// translator. A page is translated only when its language pack is installed; otherwise the
// screen is told why, so it can say so once.

import { Platform } from 'react-native';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { detectLanguage, langPackStatus } from '@/lib/lang-packs';
import { bumpPageEpoch, translatePageBatch } from '@/lib/translation-service';
import type { TranslationOptions } from 'mera-news-browser';

export type TranslatorNote =
  | { kind: 'packMissing'; source: string; target: string }
  | { kind: 'needsIos18' }
  | { kind: 'cannotTranslate'; source?: string };

const sameUrl = (a: string, b: string | undefined) => {
  if (!b) return false;
  try {
    const x = new URL(a), y = new URL(b);
    return x.origin + x.pathname === y.origin + y.pathname;
  } catch {
    return false;
  }
};

// ML Kit only knows bare tags ('zh', not 'zh-Hans'); iOS keeps the script to tell the Chinese scripts apart.
export const nativeCode = (code: string) => (Platform.OS === 'android' ? primarySubtag(canonicalizeLanguageCode(code) ?? code) : code);

export function createPageTranslator(o: {
  target: string;
  enabled: boolean;
  articleUrl?: string;
  /** The article's language; trusted only on the article's own URL. */
  sourceHint?: string | null;
  onNote: (n: TranslatorNote) => void;
}): TranslationOptions {
  let epoch = 0;
  return {
    target: o.target,
    enabled: o.enabled,
    async resolveSource(page) {
      epoch = bumpPageEpoch(); // a new page supersedes every batch still waiting
      const raw = (sameUrl(page.url, o.articleUrl) ? o.sourceHint : null) ?? page.declaredLanguage ?? (await detectLanguage(page.sample));
      const source = raw ? (canonicalizeLanguageCode(raw) ?? raw) : null;
      if (!source) {
        o.onNote({ kind: 'cannotTranslate' });
        return null;
      }
      // The module skips a page already in the target itself; it needs the source back to show the chip.
      if (primarySubtag(source) === primarySubtag(o.target)) return source;
      const status = await langPackStatus(nativeCode(source), nativeCode(o.target));
      if (status === 'installed') return source;
      if (status === 'downloadable') o.onNote({ kind: 'packMissing', source, target: o.target });
      else o.onNote(Platform.OS === 'ios' && Number(Platform.Version) < 18 ? { kind: 'needsIos18' } : { kind: 'cannotTranslate', source });
      return null;
    },
    translate: (texts, source, target) => translatePageBatch(texts, source, target, { epoch }),
  };
}

/** Supersede anything still queued when the browser closes. */
export const endPageTranslation = (): void => void bumpPageEpoch();
