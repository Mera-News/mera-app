// The languages the page-language panel offers for one page: the app's own languages the phone
// can translate this page's language into, the reader's own first, then those already on the
// phone, then the rest (which need a download).

import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { nativeCode } from '@/lib/browser/translator';
import { langPackStatus } from '@/lib/lang-packs';
import { SUPPORTED_LANGUAGES } from '@/lib/translation-service';
import { mlkitAvailable, mlkitCodeOf, refreshModels, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import { Platform } from 'react-native';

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

export async function pageLanguageOptions(source: string, appLanguage: string): Promise<LanguageOption[]> {
  // The translator and the module skip any pair sharing a primary tag, so zh-Hant on a zh-Hans page would do nothing.
  const own = primarySubtag(canon(source));
  const rank = (o: LanguageOption) => (sameLanguage(o.code, appLanguage) ? 0 : o.installed ? 1 : 2);
  if (usesMlKit(appLanguage) && mlkitAvailable()) {
    // ML Kit: every app language it has a model for. A model not on the phone downloads when picked.
    if (!mlkitCodeOf(source)) return [];
    await refreshModels();
    const have = useLanguageModels.getState().states;
    return SUPPORTED_LANGUAGES.filter((l) => primarySubtag(canon(l.code)) !== own && mlkitCodeOf(l.code) && !(Platform.OS === 'ios' && l.code === 'zh-Hant')) // its one Chinese model writes Simplified
      .map((l) => ({ code: l.code as string, native: l.native as string, installed: have[mlkitCodeOf(l.code) as string] === 'onPhone' }))
      .sort((a, b) => rank(a) - rank(b));
  }
  const rows = await Promise.all(
    SUPPORTED_LANGUAGES.filter((l) => primarySubtag(canon(l.code)) !== own).map(async (l) => ({
      code: l.code as string,
      native: l.native as string,
      status: await langPackStatus(nativeCode(source), nativeCode(l.code)),
    })),
  );
  return rows
    .filter((r) => r.status !== 'unsupported')
    .map((r) => ({ code: r.code, native: r.native, installed: r.status === 'installed' }))
    .sort((a, b) => rank(a) - rank(b)); // stable: ties keep the app's alphabetical list order
}
