// The languages the page-language panel offers for one page: in cloud mode every app language and
// every ML Kit language, all ready; with ML Kit every language it has, on Apple's path the app's own
// languages the phone can translate into; the reader's own first, then those already on the phone,
// then the rest (which need a download).

import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { nativeCode } from '@/lib/browser/translator';
import { langPackStatus } from '@/lib/lang-packs';
import { getNativeLanguageName } from '@/lib/translation-service';
import { SUPPORTED_LANGUAGES } from '@/lib/supported-languages';
import { allModelCodes, mlkitAvailable, mlkitCodeOf, refreshModels, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';

export interface LanguageOption {
  code: string;
  /** The language's name in its own script. */
  native: string;
  installed: boolean;
}

const canon = (c: string) => canonicalizeLanguageCode(c) ?? c;

/** The two Chinese scripts are different languages here; every other code compares by its primary tag. */
export const sameLanguage = (a: string, b: string): boolean => {
  const x = canon(a), y = canon(b);
  return x === y || (primarySubtag(x) === primarySubtag(y) && primarySubtag(x) !== 'zh');
};

export async function pageLanguageOptions(source: string, appLanguage: string, cloud = false): Promise<LanguageOption[]> {
  // The translator and the module skip any pair sharing a primary tag, so zh-Hant on a zh-Hans page would do nothing.
  const own = primarySubtag(canon(source));
  const rank = (o: LanguageOption) => (sameLanguage(o.code, appLanguage) ? 0 : o.installed ? 1 : 2);
  if (cloud) {
    // Nothing to download: the app's languages (Traditional Chinese included), then the rest ML Kit names.
    const app = SUPPORTED_LANGUAGES.map((l) => l.code as string);
    const extra = allModelCodes().filter((m) => !app.some((c) => primarySubtag(canon(c)) === m));
    return [...app, ...extra]
      .filter((c) => primarySubtag(canon(c)) !== own)
      .map((code) => ({ code, native: getNativeLanguageName(code) ?? code, installed: true }))
      .sort((a, b) => rank(a) - rank(b) || a.native.localeCompare(b.native));
  }
  if (usesMlKit(appLanguage) && mlkitAvailable()) {
    // ML Kit: every app language it has a model for. A model not on the phone downloads when picked.
    if (!mlkitCodeOf(source)) return [];
    await refreshModels();
    const have = useLanguageModels.getState().states;
    // Every language ML Kit has (owner), named in itself. One of the app's own languages keeps the
    // app's code (zh-Hans, pt-BR) so the chip and the target read as they do elsewhere; ML Kit's one
    // Chinese model writes Simplified, so it is never offered as Traditional.
    const appCode = (m: string) => SUPPORTED_LANGUAGES.find((l) => l.code !== 'zh-Hant' && primarySubtag(canon(l.code)) === m)?.code ?? m;
    return allModelCodes()
      .filter((m) => m !== own)
      .map((m) => {
        const code = appCode(m);
        return { code, native: getNativeLanguageName(code) ?? code, installed: have[m] === 'onPhone' };
      })
      .sort((a, b) => rank(a) - rank(b) || a.native.localeCompare(b.native));
  }
  const rows = await Promise.all(
    SUPPORTED_LANGUAGES.filter((l) => primarySubtag(canon(l.code)) !== own).map(async (l) => ({
      code: l.code as string,
      native: l.endonym as string,
      status: await langPackStatus(nativeCode(source), nativeCode(l.code)),
    })),
  );
  return rows
    .filter((r) => r.status !== 'unsupported')
    .map((r) => ({ code: r.code, native: r.native, installed: r.status === 'installed' }))
    .sort((a, b) => rank(a) - rank(b)); // stable: ties keep the app's alphabetical list order
}
