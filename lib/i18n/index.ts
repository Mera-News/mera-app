import './plural-rules';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { I18nManager } from 'react-native';

import en from '@/lib/locales/en.json';
import { RTL_LANGUAGES } from '@/lib/supported-languages';

export { SUPPORTED_LANGUAGES as APP_LANGUAGES } from '@/lib/supported-languages';
export type { SupportedLanguage as AppLanguage } from '@/lib/supported-languages';

// Every dictionary but English loads on first use: 60 bundles parsed at launch cost start-up time
// for languages one reader in sixty uses. Keyed by app-language code; the file name differs for
// pt, zh-Hans and zh-Hant. Metro needs each require to be a literal path.
const LOCALE_LOADERS: Record<string, () => object> = {
    af: () => require('../locales/af.json'),
    ar: () => require('../locales/ar.json'),
    be: () => require('../locales/be.json'),
    bg: () => require('../locales/bg.json'),
    bn: () => require('../locales/bn.json'),
    ca: () => require('../locales/ca.json'),
    cs: () => require('../locales/cs.json'),
    cy: () => require('../locales/cy.json'),
    da: () => require('../locales/da.json'),
    de: () => require('../locales/de.json'),
    el: () => require('../locales/el.json'),
    eo: () => require('../locales/eo.json'),
    es: () => require('../locales/es.json'),
    et: () => require('../locales/et.json'),
    fa: () => require('../locales/fa.json'),
    fi: () => require('../locales/fi.json'),
    fr: () => require('../locales/fr.json'),
    ga: () => require('../locales/ga.json'),
    gl: () => require('../locales/gl.json'),
    gu: () => require('../locales/gu.json'),
    he: () => require('../locales/he.json'),
    hi: () => require('../locales/hi.json'),
    hr: () => require('../locales/hr.json'),
    ht: () => require('../locales/ht.json'),
    hu: () => require('../locales/hu.json'),
    id: () => require('../locales/id.json'),
    is: () => require('../locales/is.json'),
    it: () => require('../locales/it.json'),
    ja: () => require('../locales/ja.json'),
    ka: () => require('../locales/ka.json'),
    kn: () => require('../locales/kn.json'),
    ko: () => require('../locales/ko.json'),
    lt: () => require('../locales/lt.json'),
    lv: () => require('../locales/lv.json'),
    mk: () => require('../locales/mk.json'),
    mr: () => require('../locales/mr.json'),
    ms: () => require('../locales/ms.json'),
    mt: () => require('../locales/mt.json'),
    nl: () => require('../locales/nl.json'),
    no: () => require('../locales/no.json'),
    pl: () => require('../locales/pl.json'),
    pt: () => require('../locales/pt-BR.json'),
    ro: () => require('../locales/ro.json'),
    ru: () => require('../locales/ru.json'),
    sk: () => require('../locales/sk.json'),
    sl: () => require('../locales/sl.json'),
    sq: () => require('../locales/sq.json'),
    sv: () => require('../locales/sv.json'),
    sw: () => require('../locales/sw.json'),
    ta: () => require('../locales/ta.json'),
    te: () => require('../locales/te.json'),
    th: () => require('../locales/th.json'),
    tl: () => require('../locales/tl.json'),
    tr: () => require('../locales/tr.json'),
    uk: () => require('../locales/uk.json'),
    ur: () => require('../locales/ur.json'),
    vi: () => require('../locales/vi.json'),
    'zh-Hans': () => require('../locales/zh-CN.json'),
    'zh-Hant': () => require('../locales/zh-TW.json'),
};

// Resources are keyed by app-language code so a single `appLanguage` drives both i18next and the
// on-device translator. A code with no dictionary falls back to English via `fallbackLng`.
i18n.use(initReactI18next).init({
    compatibilityJSON: 'v4',
    resources: { en: { translation: en } },
    lng: 'en',
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
});

/**
 * Load a language's UI strings into i18next (idempotent, synchronous). Call it before anything
 * asks i18next for that language: `changeLanguage`, `getFixedT(code)` or `t(key, { lng })`.
 * A code with no dictionary does nothing and reads English.
 */
export function ensureLocale(code: string): void {
    if (i18n.hasResourceBundle(code, 'translation')) return;
    const load = LOCALE_LOADERS[code];
    if (load) i18n.addResourceBundle(code, 'translation', load(), true, false);
}

/**
 * Apply a language to i18n and handle RTL layout for right-to-left languages.
 * Call this after hydrating the app-language store.
 * For RTL changes the caller must trigger an app reload (see `needsRtlRestart`).
 *
 * Both native flags are written on EVERY call, never behind an
 * `I18nManager.isRTL` comparison: `isRTL` is frozen at JS start, so after
 * en -> ar -> en in one process it still reads false and a guarded write left
 * `forceRTL(true)` persisted. `allowRTL(false)` is what keeps an English app LTR
 * on a phone set to Arabic (the native default allows RTL from the phone).
 */
export function applyLanguage(lang: string): void {
    ensureLocale(lang);
    i18n.changeLanguage(lang);
    const isRTL = RTL_LANGUAGES.has(lang);
    I18nManager.allowRTL(isRTL);
    I18nManager.forceRTL(isRTL);
}

/** True when the running layout (fixed at JS start) differs from what `lang` needs. */
export function needsRtlRestart(lang: string): boolean {
    return RTL_LANGUAGES.has(lang) !== I18nManager.isRTL;
}

/**
 * Swap the UI strings and NOTHING else — deliberately not `applyLanguage`.
 *
 * Used while a language switch is still provisional: the user has picked a
 * language but the OS has not finished preparing its translation pack, so the
 * choice may still fail, time out, or be cancelled. The bundled UI strings need
 * no download, so there is no reason to make the reader wait for them — that is
 * the whole point, since the instruction they need ("tap the download icon") is
 * useless in a language they cannot read.
 *
 * What it must NOT do, and why:
 *
 *  - `I18nManager.forceRTL` is a PERSISTED NATIVE FLAG that only takes effect
 *    after a reload. Toggling it for a switch that may be reverted risks the
 *    app being killed mid-probe with the flag saved and `app_language` not —
 *    which is an RTL layout wrapped around LTR strings on next launch. RTL
 *    therefore stays in `applyLanguage`, on the commit path only.
 *  - It does not touch the store or the database. `appLanguage` remains the
 *    language the user is actually on, which is what makes the revert trivial:
 *    re-apply the store's value and the preview is undone.
 *
 * Dictionaries are bundled and loaded synchronously, so this lands synchronously — verified,
 * and relied upon by the failure alerts, which are built immediately after the
 * revert and must come out in the language the user was returned to.
 *
 * See `lib/hooks/use-language-switch.ts` for the state machine that owns this.
 */
export function previewLanguage(lang: string): void {
    ensureLocale(lang);
    i18n.changeLanguage(lang);
}

export default i18n;
