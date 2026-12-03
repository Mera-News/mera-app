// Builds the page-translation options for the in-app browser from the app's on-device
// translator. A page is translated only when its language pack is installed; otherwise the
// screen is told why, so it can say so once.

import { Platform } from 'react-native';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { detectLanguage, langPackStatus } from '@/lib/lang-packs';
import { bumpPageEpoch, translatePageBatch } from '@/lib/translation-service';
import { getModels, mlkitAvailable, mlkitCodeOf, refreshModels, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import type { TranslationOptions } from 'mera-news-browser';

export type TranslatorNote =
  | { kind: 'packMissing'; source: string; target: string }
  | { kind: 'needsIos18' }
  | { kind: 'cannotTranslate'; source?: string }
  // ML Kit path: a missing model downloads by itself; these three tell the screen what to say.
  | { kind: 'gettingModel'; source: string; code: string }
  | { kind: 'modelReady' }
  | { kind: 'getFailed'; source: string; code: string };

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
  /** Decides the engine: ML Kit everywhere except Traditional Chinese on iOS. */
  appLanguage: string;
  articleUrl?: string;
  /** The article's language; trusted only on the article's own URL. */
  sourceHint?: string | null;
  onNote: (n: TranslatorNote) => void;
}): TranslationOptions {
  let epoch = 0;
  const mlkit = usesMlKit(o.appLanguage) && mlkitAvailable();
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
      if (mlkit) {
        const from = mlkitCodeOf(source), to = mlkitCodeOf(o.target);
        if (!from || !to) {
          o.onNote({ kind: 'cannotTranslate', source });
          return null;
        }
        await refreshModels();
        const have = () => useLanguageModels.getState().states;
        const first = [from, to, 'en'].find((c) => have()[c] !== 'onPhone');
        if (first) {
          // No prompt and no Get: the model downloads, then the page translates.
          o.onNote({ kind: 'gettingModel', source, code: first });
          if (!(await getModels([from, to]))) {
            o.onNote({ kind: 'getFailed', source, code: [from, to, 'en'].find((c) => have()[c] !== 'onPhone') ?? first });
            return null;
          }
          o.onNote({ kind: 'modelReady' });
        }
        return source;
      }
      const status = await langPackStatus(nativeCode(source), nativeCode(o.target));
      if (status === 'installed') return source;
      if (status === 'downloadable') o.onNote({ kind: 'packMissing', source, target: o.target });
      else o.onNote(Platform.OS === 'ios' && Number(Platform.Version) < 18 ? { kind: 'needsIos18' } : { kind: 'cannotTranslate', source });
      return null;
    },
    translate: (texts, source, target) => translatePageBatch(texts, source, target, { epoch, mlkit }),
  };
}

/** Supersede anything still queued when the browser closes. */
export const endPageTranslation = (): void => void bumpPageEpoch();
