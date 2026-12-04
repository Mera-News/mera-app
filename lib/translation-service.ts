import { onPrepareTranslation, onTranslateTask } from 'expo-translate-text';
import { mlkitTranslate } from '@/lib/lang-packs';
import { getModel, getModels, mlkitAvailable, mlkitCodeOf, modelsOnPhone, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import * as Device from 'expo-device';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import logger from '@/lib/logger';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { getLanguageNameIn } from '@/lib/algorithms/language-names';
import { sleep } from '@/lib/utils/sleep';
import { detectLanguage, langPackStatus } from '@/lib/lang-packs';
import {
    __resetDeviceVerifiedLanguagesForTests,
    clearDeviceVerifiedLanguage,
    isDeviceVerifiedLanguage,
    loadDeviceVerifiedLanguages,
    markDeviceVerifiedLanguage,
} from '@/lib/translation-device-verified';
import {
    __resetTranslationQueueForTests,
    DROPPED,
    enqueueTranslationTask,
    getTranslationBackgroundGeneration,
    getTranslationEpoch,
    isDropped,
    isTranslationQueueActive,
    PROBE_PRIORITY,
    subscribeQueueActive,
    type TranslationBatchSpec,
    type TranslationTaskContext,
} from '@/lib/translation-queue';

/**
 * Resolve a BCP-47 / ISO-639 language code to its English display name.
 * Falls back to null if the code is unknown — callers should handle that
 * (e.g. show "another language").
 *
 * Prefer {@link getLocalizedLanguageName} for anything user-facing: this
 * one is English-only and reads as gibberish inside a translated sentence.
 */
export function getLanguageName(code: string | null | undefined): string | null {
    return getLanguageNameIn(code, 'en');
}

/**
 * Resolve a language code to its endonym (the language's name written in
 * that language itself), e.g. "fr" → "Français", "ja" → "日本語". Looks up
 * the curated SUPPORTED_LANGUAGES list first; falls back to the English
 * name from getLanguageName if no endonym is available; returns null if
 * the code is unknown.
 *
 * NOT used for article metadata — a reader who doesn't know the script
 * can't read the endonym. That surface uses getLocalizedLanguageName.
 * This stays for the UI-language pickers, which show a language to people
 * who by definition read it.
 */
export function getNativeLanguageName(code: string | null | undefined): string | null {
    if (!code) return null;
    // Canonicalize first, so 'zh-TW' resolves to the Traditional entry
    // rather than matching 'zh-Hans' on the bare primary subtag.
    const canonical = canonicalizeLanguageCode(code);
    if (!canonical) return null;
    const match = SUPPORTED_LANGUAGES.find((l) => l.code === canonical)
        ?? SUPPORTED_LANGUAGES.find((l) => l.code === canonical.split('-')[0]);
    if (match) return match.native;
    return MLKIT_ENDONYMS[primarySubtag(canonical)] ?? getLanguageName(code);
}

// Every other language ML Kit translates, in itself (the browser lists them all; Hermes has no
// Intl.DisplayNames to ask). The app's own 20 come from SUPPORTED_LANGUAGES above.
const MLKIT_ENDONYMS: Record<string, string> = {
    af: 'Afrikaans', be: 'Беларуская', bg: 'Български', bn: 'বাংলা', ca: 'Català', cs: 'Čeština',
    cy: 'Cymraeg', da: 'Dansk', el: 'Ελληνικά', eo: 'Esperanto', et: 'Eesti', fa: 'فارسی', fi: 'Suomi',
    ga: 'Gaeilge', gl: 'Galego', gu: 'ગુજરાતી', he: 'עברית', hr: 'Hrvatski', ht: 'Kreyòl ayisyen',
    hu: 'Magyar', is: 'Íslenska', ka: 'ქართული', kn: 'ಕನ್ನಡ', lt: 'Lietuvių', lv: 'Latviešu',
    mk: 'Македонски', mr: 'मराठी', ms: 'Bahasa Melayu', mt: 'Malti', no: 'Norsk', ro: 'Română',
    sk: 'Slovenčina', sl: 'Slovenščina', sq: 'Shqip', sv: 'Svenska', sw: 'Kiswahili', ta: 'தமிழ்',
    te: 'తెలుగు', tl: 'Filipino', ur: 'اردو',
};

// The app's UI-language list — drives the language picker, the endonym
// lookup in getNativeLanguageName, and the persona agent's language name
// resolution. NOT the set used to decide whether the OS can translate a
// given article (that's platform-specific — see
// {IOS,ANDROID}_TRANSLATION_SOURCE_CODES below).
export const SUPPORTED_LANGUAGES = [
    { code: 'ar', name: 'Arabic', native: 'العربية' },
    { code: 'zh-Hans', name: 'Chinese (Simplified)', native: '简体中文' },
    { code: 'zh-Hant', name: 'Chinese (Traditional)', native: '繁體中文' },
    { code: 'nl', name: 'Dutch', native: 'Nederlands' },
    { code: 'en', name: 'English', native: 'English' },
    { code: 'fr', name: 'French', native: 'Français' },
    { code: 'de', name: 'German', native: 'Deutsch' },
    { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
    { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
    { code: 'it', name: 'Italian', native: 'Italiano' },
    { code: 'ja', name: 'Japanese', native: '日本語' },
    { code: 'ko', name: 'Korean', native: '한국어' },
    { code: 'pl', name: 'Polish', native: 'Polski' },
    { code: 'pt', name: 'Portuguese', native: 'Português' },
    { code: 'ru', name: 'Russian', native: 'Русский' },
    { code: 'es', name: 'Spanish', native: 'Español' },
    { code: 'th', name: 'Thai', native: 'ไทย' },
    { code: 'tr', name: 'Turkish', native: 'Türkçe' },
    { code: 'uk', name: 'Ukrainian', native: 'Українська' },
    { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
] as const;

export type SupportedLanguage = typeof SUPPORTED_LANGUAGES[number];

const UI_LOCALE_CODES = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));

/**
 * Resolve an arbitrary feed language code to the i18next resource key for it,
 * or null when the app ships no UI strings in that language. Mirrors the
 * `resources` keys in `lib/i18n/index.ts`, which are exactly the
 * SUPPORTED_LANGUAGES codes.
 *
 * The null matters: i18n is configured with `fallbackLng: 'en'`, so asking
 * `t(key, { lng })` for a language with no bundle silently returns English.
 * Only ~20 of the ~75 languages that actually appear in the feed have one, so
 * callers need to distinguish "no bundle" from "English" themselves.
 */
export function resolveUiLocale(code: string | null | undefined): string | null {
    const canonical = canonicalizeLanguageCode(code);
    return canonical && UI_LOCALE_CODES.has(canonical) ? canonical : null;
}

// Google Translate's `tl` wants the region codes for Chinese, not the app's script codes.
const GOOGLE_TRANSLATE_CODE_MAP: Record<string, string> = {
    'zh-Hans': 'zh-CN',
    'zh-Hant': 'zh-TW',
};

/**
 * The article page through Google Translate, in the app language. Only for an article this phone
 * cannot translate (owner): the page goes through Google, so it is the reader's tap, never a fallback.
 */
export function buildGoogleTranslateUrl(articleUrl: string, appLanguage: string): string {
    const tl = GOOGLE_TRANSLATE_CODE_MAP[appLanguage] ?? appLanguage;
    return `https://translate.google.com/translate?sl=auto&tl=${tl}&u=${encodeURIComponent(articleUrl)}`;
}

/**
 * The language code to hand the NATIVE translator, which is not always the
 * app's canonical code.
 *
 * Android's bridge resolves the tag through ML Kit's
 * `TranslateLanguage.fromLanguageTag`, which only knows bare ISO-639-1 tags —
 * it returns null for every script-suffixed code the app uses, and the module
 * then throws `Invalid target language: zh-Hans` (MERA-APP-6H). The support
 * check already reduced to the primary subtag
 * (`ANDROID_TRANSLATION_SOURCE_CODES.has(primarySubtag(...))`, see
 * canTranslateIntoLanguage) while the CALL passed the full tag, so Android
 * answered "yes, I can translate into zh-Hans" and then rejected it — the
 * asymmetry is the bug, and this makes both halves agree.
 *
 * ML Kit has one Chinese model (Simplified), so zh-Hant readers get Simplified
 * output on Android rather than nothing. That is the platform's own limit.
 *
 * iOS is passed through unchanged: Apple's Translation framework takes BCP-47
 * and needs the script subtag to tell the two Chinese scripts apart.
 */
/**
 * The feed's native calls on iOS go to ML Kit (source 'en', the feed translates English titles)
 * unless the reader is on Apple's path (Traditional Chinese) or this build has no ML Kit.
 * Android keeps expo-translate-text, which runs the same ML Kit models and downloads them itself.
 */
export function mlkitFeed(targetLangCode: string): boolean {
    return Platform.OS === 'ios' && usesMlKit(targetLangCode) && mlkitCodeOf(targetLangCode) !== null;
}

/**
 * The feed never reaches this with a model missing (isNativeCallGated skips it and the launch
 * download fetches the pair). Only the language-switch probe can: it downloads inside its own 90s call.
 */
async function mlkitFeedCall(input: NativeInput, targetLangCode: string, sourceLangCode: string): Promise<{ translatedTexts?: unknown }> {
    const tgt = mlkitCodeOf(targetLangCode) as string;
    if (!(await getModels([sourceLangCode, tgt]))) throw new Error('Language models did not download');
    const keys = typeof input === 'string' ? null : Object.keys(input);
    const out = await mlkitTranslate(keys ? keys.map((k) => (input as Record<string, string>)[k]) : [input as string], sourceLangCode, tgt);
    return { translatedTexts: keys ? Object.fromEntries(keys.map((k, i) => [k, out[i]])) : out[0] };
}

function nativeTargetLangCode(targetLangCode: string): string {
    if (Platform.OS !== 'android') return targetLangCode;
    const canonical = canonicalizeLanguageCode(targetLangCode) ?? targetLangCode;
    return primarySubtag(canonical);
}

// Apple's on-device translation (the Translate button in the in-app Safari
// view), keyed to the iOS major that first supported the language as a
// TRANSLATION SOURCE. The app's deployment target is iOS 15.1, so every
// bucket from 15 up is reachable in the field.
//
//   14  launch set
//   15  Chinese (Traditional)
//   16  Dutch, Indonesian, Polish, Thai, Turkish, Vietnamese
//   17  Ukrainian
//   18  Hindi
//   27  Cantonese, Danish, Hebrew, Malay, Norwegian Bokmål, Swedish
//
// iOS 27 also adds Portuguese (Portugal) and Spanish (Mexico/US), but those
// are regional variants of languages whose SOURCE support dates to 14 — a
// pt-PT article has been translatable all along, so they are not listed.
const IOS_TRANSLATION_MIN_VERSION: Record<string, number> = {
    ar: 14, 'zh-Hans': 14, en: 14, fr: 14, de: 14, it: 14, ja: 14,
    ko: 14, pt: 14, ru: 14, es: 14,
    'zh-Hant': 15,
    nl: 16, id: 16, pl: 16, th: 16, tr: 16, vi: 16,
    uk: 17,
    hi: 18,
    yue: 27, da: 27, he: 27, ms: 27, no: 27, sv: 27,
};

// Google ML Kit on-device translation. Source list per
// https://developers.google.com/ml-kit/language/translation/translation-language-support
// No version gate — ML Kit downloads models on demand rather than shipping
// them with the OS.
const ANDROID_TRANSLATION_SOURCE_CODES = new Set<string>([
    'af', 'ar', 'be', 'bg', 'bn', 'ca', 'cs', 'cy', 'da', 'de', 'el', 'en',
    'eo', 'es', 'et', 'fa', 'fi', 'fr', 'ga', 'gl', 'gu', 'he', 'hi', 'hr',
    'ht', 'hu', 'id', 'is', 'it', 'ja', 'ka', 'kn', 'ko', 'lt', 'lv', 'mk',
    'mr', 'ms', 'mt', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sq',
    'sv', 'sw', 'ta', 'te', 'th', 'tl', 'tr', 'uk', 'ur', 'vi', 'zh',
]);

/** Major version of the running OS, or null when it can't be determined. */
function readOSMajor(): number | null {
    const raw = Device.osVersion;
    if (!raw) return null;
    const major = parseInt(String(raw).split('.')[0], 10);
    return Number.isNaN(major) ? null : major;
}

// Read once — the OS can't change under a running app.
let cachedOSMajor: number | null | undefined;
function currentOSMajor(): number | null {
    if (cachedOSMajor === undefined) cachedOSMajor = readOSMajor();
    return cachedOSMajor;
}

/** Test seam — resets the memoized OS version. */
export function __resetOSMajorCacheForTests(): void {
    cachedOSMajor = undefined;
}

export type TranslatableStatus = 'translatable' | 'not-translatable' | 'same-language' | 'unknown';

export type TranslationUnsupportedReason =
    /** The OS supports this language, but on a newer version than this device runs. */
    | 'os-outdated'
    /** No on-device translator handles this language on this platform at all. */
    | 'unsupported-language'
    /** Platform has no on-device translator (web). */
    | 'no-translator';

export interface ArticleTranslationSupport {
    status: TranslatableStatus;
    /** Only set when status is 'not-translatable'. */
    reason?: TranslationUnsupportedReason;
    /** iOS major that would make this article translatable ('os-outdated' only). */
    requiredOSMajor?: number;
    /** The device's iOS major ('os-outdated' only). */
    currentOSMajor?: number;
}

/**
 * Whether the device can translate an article for the user, and — when it
 * can't — why not, so the UI can tell the difference between "update iOS"
 * and "this language isn't supported at all".
 *
 * `osMajorOverride` exists for tests; production callers omit it.
 */
export function getArticleTranslationSupport(
    originalLang: string | null | undefined,
    appLanguage: string,
    osMajorOverride?: number,
): ArticleTranslationSupport {
    const canonical = canonicalizeLanguageCode(originalLang);
    // A missing language is not the reader's: hiding Google Translate here left
    // an unlabelled foreign article with no way to translate it (MERA-APP-99).
    if (!canonical) return { status: 'unknown' };

    const canonicalApp = canonicalizeLanguageCode(appLanguage);
    // Chinese is compared at script level: a Simplified reader can't read a
    // Traditional article, so those are genuinely different languages here.
    if (canonicalApp && canonical === canonicalApp) return { status: 'same-language' };

    if (Platform.OS === 'android') {
        const supported = ANDROID_TRANSLATION_SOURCE_CODES.has(primarySubtag(canonical));
        return supported
            ? { status: 'translatable' }
            : { status: 'not-translatable', reason: 'unsupported-language' };
    }

    if (Platform.OS !== 'ios') {
        return { status: 'not-translatable', reason: 'no-translator' };
    }

    // ML Kit translates the page (the in-app browser), so Apple's per-language iOS table does not apply.
    if (usesMlKit(appLanguage) && mlkitAvailable()) {
        return mlkitCodeOf(canonical) && mlkitCodeOf(appLanguage)
            ? { status: 'translatable' }
            : { status: 'not-translatable', reason: 'unsupported-language' };
    }

    const required = IOS_TRANSLATION_MIN_VERSION[canonical]
        ?? IOS_TRANSLATION_MIN_VERSION[primarySubtag(canonical)];
    if (required === undefined) {
        return { status: 'not-translatable', reason: 'unsupported-language' };
    }

    const osMajor = osMajorOverride ?? currentOSMajor();
    // Unknown OS version: assume the language works rather than nagging the
    // user to update to a version we can't prove they're missing.
    if (osMajor === null || osMajor === undefined) return { status: 'translatable' };
    if (osMajor >= required) return { status: 'translatable' };

    return {
        status: 'not-translatable',
        reason: 'os-outdated',
        requiredOSMajor: required,
        currentOSMajor: osMajor,
    };
}

/**
 * Determines translation status for an article vs the user's app language.
 * - 'same-language': article is already in the user's language — hide notice
 * - 'translatable': different language AND the device's on-device translator can handle it
 * - 'not-translatable': different language and the device can't translate it
 * - 'unknown': the article carries no usable language code, so neither is proven
 *
 * Thin wrapper over {@link getArticleTranslationSupport} for callers that
 * only need the status.
 */
export function getArticleTranslatableStatus(
    originalLang: string | null | undefined,
    appLanguage: string,
): TranslatableStatus {
    return getArticleTranslationSupport(originalLang, appLanguage).status;
}

/**
 * Whether this device's OS can translate INTO the given language at all.
 *
 * Reuses the same per-language iOS-version ladder as
 * {@link getArticleTranslationSupport} rather than duplicating it. Apple ships
 * one asset per language and adds it in both directions in the same release,
 * so the "first iOS that supported X" year is the same whether X is the source
 * or the target.
 *
 * The point of asking is to never *attempt* a translation that cannot
 * possibly succeed: an attempt that is doomed still costs the user a system
 * sheet before it fails.
 */
export function canTranslateIntoLanguage(
    targetLangCode: string,
    osMajorOverride?: number,
): boolean {
    if (Platform.OS === 'android') {
        return ANDROID_TRANSLATION_SOURCE_CODES.has(
            primarySubtag(canonicalizeLanguageCode(targetLangCode) ?? targetLangCode),
        );
    }
    if (Platform.OS !== 'ios') return false;
    // ML Kit runs on the app's minimum iOS, so Apple's per-language iOS floor does not apply.
    if (mlkitFeed(targetLangCode)) return true;
    return appleSupportsLanguage(targetLangCode, osMajorOverride);
}

/** Apple's per-language iOS floor, the same in both directions. */
function appleSupportsLanguage(code: string, osMajorOverride?: number): boolean {
    const canonical = canonicalizeLanguageCode(code) ?? code;
    const required = IOS_TRANSLATION_MIN_VERSION[canonical]
        ?? IOS_TRANSLATION_MIN_VERSION[primarySubtag(canonical)];
    if (required === undefined) return false;

    const osMajor = osMajorOverride ?? currentOSMajor();
    // Unknown OS version: assume it works rather than disabling a feature we
    // can't prove is missing (mirrors getArticleTranslationSupport).
    if (osMajor === null || osMajor === undefined) return true;
    return osMajor >= required;
}

// ─────────────────────────────────────────────────────────────────────────────
// Translation availability breaker
// ─────────────────────────────────────────────────────────────────────────────
//
// APPLE PATH ONLY (ML Kit shows no sheet; see mlkitFeed). THE BUG THIS EXISTS FOR. Apple's `.translationTask` presents a system
// "Download language" sheet from INSIDE the native call whenever the target
// language's assets aren't installed (expo-translate-text's
// ios/TranslationViews.swift). Each sheet belongs to exactly one call — the
// native module tears its hosting controller down on both success and error
// (ios/ExpoTranslateTextModule.swift) — so a sheet that "keeps popping up"
// can only mean we keep calling. And we did: every visible
// <TranslatableDynamic> fires its own request, each request was retried up to
// four times, and nothing remembered that the previous one had failed.
//
// The break is deliberately CAUSE-INDEPENDENT. Any failure counts, whatever
// it was and whether or not we can name it. Nothing here parses the error
// message: Apple hands the bridge a localized string, not a code
// (ios/TranslationHelpers.swift), so "the pack is still downloading", "the
// download failed" and "unsupported language pair" are indistinguishable from
// JS. Classification must never be load-bearing for un-blocking the user.
//
// It is a counter, not a latch. Any success resets it, the state is in-memory
// only, and switching language clears it — being offline once cannot cost the
// user a language permanently.

/**
 * Consecutive failures for one target language before we stop calling out,
 * for a language we have NEVER successfully translated into.
 *
 * Two, because an unverified language is the only one whose native call can
 * present Apple's download sheet, so its failures must be cheap.
 */
export const TRANSLATION_FAILURE_THRESHOLD = 2;

/**
 * The same budget for a language that HAS translated successfully this session.
 *
 * Higher, and deliberately so: the assets are installed (that is what
 * "verified" means), so no further call can present a sheet, and the failures
 * that remain are the transient "translation session busy" kind. Two was tuned
 * for the sheet-storm case and is far too tight here — it let one bad moment
 * cost the user translation for the rest of the session.
 */
export const VERIFIED_TRANSLATION_FAILURE_THRESHOLD = 5;

export interface TranslationFailureState {
    readonly targetLangCode: string;
    /** Raw OS message. Diagnostic only — never user-facing, never branched on. */
    readonly lastError: string | null;
    /**
     * True when retrying is known to be pointless — the two cases we can
     * establish WITHOUT guessing at Apple's error strings: this OS version has
     * no translator for the language at all
     * ({@link canTranslateIntoLanguage}), or this device has no on-device
     * translator at all ({@link deviceCanTranslate}). The UI offers no retry
     * for these.
     *
     * False means "we don't know why". That covers both "the pack is still
     * downloading" and "the download failed", which the native bridge gives us
     * no way to tell apart, so the copy has to own the uncertainty.
     */
    readonly permanent: boolean;
    /**
     * True only for the whole-device case: on-device translation does not work
     * here at all, for any language. Distinct from `permanent` alone, which
     * also covers "this iOS is too old for THIS language" — different copy,
     * because telling someone to update iOS would be a lie.
     */
    readonly deviceUnsupported: boolean;
}

const failureCounts = new Map<string, number>();

/**
 * Per text, per language, this session: its failures and its retry schedule.
 * After a 'failed' outcome the text may be asked again at +30s, then +2min,
 * then +10min after each successive failure; after the third retry fails it is
 * exhausted for the session. The SERVICE runs the retries: at the due time it
 * puts the text back into the one queue, at the lowest priority, but only while
 * some node has declared interest ({@link retainTranslationInterest}); with no
 * interest the retry is owed and goes the moment interest rises. A render
 * surface never counts retries and keeps no timers. `noBatch` marks a text that
 * failed inside a batch: it retries alone.
 */
interface TextAttempts {
    failed: number;
    noBatch: boolean;
    /** When the next attempt is allowed; null when none is scheduled. */
    dueAt: number | null;
    /** The last outcome was 'failed' (retrying or exhausted). */
    lastFailed: boolean;
    /** Due, but nobody was looking: runs when interest rises. */
    owed: boolean;
    timer: ReturnType<typeof setTimeout> | null;
}
const textAttempts = new Map<string, TextAttempts>();
/** Calls still queued or running, by (text, language), for joining. */
const joinable = new Map<string, Promise<TranslationResult>>();
/** Waits after the 1st, 2nd and 3rd failure. After the 4th failure (3 retries) the text is exhausted. */
export const TRANSLATION_RETRY_BACKOFF_MS = [30_000, 120_000, 600_000] as const;
/** Behind every fresh request (visibilityPriority tops out near 1e5 plus the offset). */
const RETRY_PRIORITY = 1e12;
/** The language the caller says `text` is written in, canonical; null when it is left to detection. */
const normalizeSource = (source: string | null | undefined): string | null =>
    source ? (canonicalizeLanguageCode(source) ?? source) : null;
const textKey = (text: string, targetLangCode: string, source?: string | null): string =>
    `${targetLangCode}\u0000${normalizeSource(source) ?? ''}\u0000${text}`;
const keyParts = (key: string): [string, string, string | null] => {
    const a = key.indexOf('\u0000');
    const b = key.indexOf('\u0000', a + 1);
    return [key.slice(b + 1), key.slice(0, a), key.slice(a + 1, b) || null];
};

/** Nodes visibly showing this text as failed, with their gate open. */
const interest = new Map<string, number>();
const failedListeners = new Map<string, Set<() => void>>();

function notifyFailed(key: string): void {
    failedListeners.get(key)?.forEach((listener) => listener());
}

/**
 * True when this text's retries are spent: {@link translateTextDetailed} would
 * answer 'failed' at once, with no native call, for the rest of the session.
 */
export function isTextFailureExhausted(text: string, targetLangCode: string, source?: string | null): boolean {
    return (textAttempts.get(textKey(text, targetLangCode, source))?.failed ?? 0) > TRANSLATION_RETRY_BACKOFF_MS.length;
}

/** When the next attempt is allowed (epoch ms); null when the text has not failed or is exhausted. */
export function getRetryDueAt(text: string, targetLangCode: string, source?: string | null): number | null {
    const entry = textAttempts.get(textKey(text, targetLangCode, source));
    if (!entry?.lastFailed || isTextFailureExhausted(text, targetLangCode, source)) return null;
    return entry.dueAt;
}

/** True while the text's last outcome is 'failed', whether it is waiting to retry or exhausted. */
export function useTextTranslationFailed(text: string, targetLangCode: string, source?: string | null): boolean {
    const key = textKey(text, targetLangCode, source);
    return useSyncExternalStore(
        (listener) => {
            let set = failedListeners.get(key);
            if (!set) {
                set = new Set();
                failedListeners.set(key, set);
            }
            set.add(listener);
            return () => {
                set!.delete(listener);
                if (set!.size === 0) failedListeners.delete(key);
            };
        },
        () => textAttempts.get(key)?.lastFailed ?? false,
        () => false,
    );
}

/**
 * Declare that a node is visibly showing this FAILED text with its gate open
 * (focused, page active, queue active). Ref-counted; the returned function
 * releases. An owed retry goes into the queue the moment interest rises.
 */
export function retainTranslationInterest(text: string, targetLangCode: string, source?: string | null): () => void {
    const key = textKey(text, targetLangCode, source);
    interest.set(key, (interest.get(key) ?? 0) + 1);
    runOwedRetry(key);
    let released = false;
    return () => {
        if (released) return;
        released = true;
        const left = (interest.get(key) ?? 1) - 1;
        if (left > 0) interest.set(key, left);
        else interest.delete(key);
    };
}

/** Most texts the retry ledger remembers; past it the oldest idle ones are forgotten (they may be asked afresh). */
const MAX_TEXT_ATTEMPTS = 5000;

function attemptsFor(text: string, targetLangCode: string, source?: string | null): TextAttempts {
    const key = textKey(text, targetLangCode, source);
    let entry = textAttempts.get(key);
    if (!entry) {
        entry = { failed: 0, noBatch: false, dueAt: null, lastFailed: false, owed: false, timer: null };
        textAttempts.set(key, entry);
        if (textAttempts.size > MAX_TEXT_ATTEMPTS) {
            // Map order is insertion order: the oldest first. A scheduled retry or a watched text stays.
            for (const [k, e] of textAttempts) {
                if (textAttempts.size <= MAX_TEXT_ATTEMPTS) break;
                if (k !== key && !e.timer && !interest.has(k)) textAttempts.delete(k);
            }
        }
    }
    return entry;
}

/** A request for this text is about to make a real attempt: any scheduled retry is now moot. */
function startAttempt(key: string): void {
    const entry = textAttempts.get(key);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.owed = false;
}

/** A real attempt ended 'failed': count it and schedule the next step, if any. */
function recordTextFailure(text: string, targetLangCode: string, source?: string | null): void {
    const key = textKey(text, targetLangCode, source);
    const entry = attemptsFor(text, targetLangCode, source);
    entry.failed += 1;
    entry.lastFailed = true;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.owed = false;
    const wait = TRANSLATION_RETRY_BACKOFF_MS[entry.failed - 1];
    if (wait === undefined) {
        entry.dueAt = null;
    } else {
        entry.dueAt = Date.now() + wait;
        entry.timer = setTimeout(() => {
            entry.timer = null;
            entry.owed = true;
            runOwedRetry(key);
        }, wait);
    }
    notifyFailed(key);
}

function recordTextSuccess(text: string, targetLangCode: string, source?: string | null): void {
    const key = textKey(text, targetLangCode, source);
    const entry = textAttempts.get(key);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    // Answered: the ledger forgets the text, so it does not grow with every text that ever failed once.
    textAttempts.delete(key);
    if (entry.lastFailed) notifyFailed(key);
}

/** Put an owed retry into the queue, if someone is looking and the app is in front. */
function runOwedRetry(key: string): void {
    const entry = textAttempts.get(key);
    if (!entry?.owed || !(interest.get(key)! > 0) || !isTranslationQueueActive()) return;
    entry.owed = false;
    const [text, targetLangCode, source] = keyParts(key);
    // Epoch-exempt: a retry's gate is interest, checked again at dispatch, not
    // the route. A route change (a pop) would drop it while the row stays
    // visible, and with interest unchanged nothing would ask again.
    void translateTextDetailed(text, targetLangCode, {
        source,
        priority: RETRY_PRIORITY,
        epochScoped: false,
        onlyWhile: () => (interest.get(key) ?? 0) > 0,
    }).then((result) => {
        if (result.status === 'ok' && result.text != null) deliverLate(text, targetLangCode, result.text, source);
        else if (result.status === 'dropped' || result.status === 'skipped') {
            // Not an attempt: still owed, for the next rise of interest, return to
            // the front, or lift of the breaker.
            const again = textAttempts.get(key);
            if (again?.lastFailed) again.owed = true;
        }
    });
}

function runAllOwedRetries(): void {
    for (const key of textAttempts.keys()) runOwedRetry(key);
}

subscribeQueueActive(() => {
    if (isTranslationQueueActive()) runAllOwedRetries();
});

function forgetTextAttemptsFor(targetLangCode: string): void {
    const prefix = `${targetLangCode}\u0000`;
    for (const [key, entry] of textAttempts) {
        if (!key.startsWith(prefix)) continue;
        if (entry.timer) clearTimeout(entry.timer);
        textAttempts.delete(key);
        notifyFailed(key);
    }
}
const blockedLanguages = new Map<string, TranslationFailureState>();
/** Languages that have produced at least one successful translation this
 *  session — proof the assets are installed, so no sheet can appear for them. */
const verifiedLanguages = new Set<string>();
const availabilityListeners = new Set<() => void>();

function notifyAvailabilityChanged(): void {
    availabilityListeners.forEach((listener) => listener());
}

// The gate for an ML Kit language reads the models on the phone: a model landing lifts it, and the
// nodes that were skipped ask again.
useLanguageModels.subscribe(() => notifyAvailabilityChanged());

function recordTranslationSuccess(targetLangCode: string): void {
    const newlyVerified = !verifiedLanguages.has(targetLangCode);
    verifiedLanguages.add(targetLangCode);
    if (newlyVerified) markDeviceVerifiedLanguage(targetLangCode);
    const wasBlocked = blockedLanguages.delete(targetLangCode);
    failureCounts.delete(targetLangCode);
    // Retries skipped while the breaker was open are owed: run them now.
    if (wasBlocked) queueMicrotask(runAllOwedRetries);
    // Verification is a state change every surface cares about: it is what
    // opens the native-call gate below, so the nodes that were rendering
    // English need to hear about it, not just the ones that were blocked.
    if (wasBlocked || newlyVerified) notifyAvailabilityChanged();
}

/**
 * After a NON-permanent block of a language that has already translated this
 * session, quiet re-verifies on a backoff: one ordinary native call on a short
 * sample at +5 min, then +15, then +60 after each failure, then none for the
 * rest of the session. Success lifts the block through the normal success
 * path (so `useTranslationSuppressed` lifts, owed retries run and nodes ask
 * again) and resets the schedule for a later block. Never the probe path: the
 * language is verified, so no call can present Apple's sheet, and an
 * unverified language is never re-verified. Each one waits for the queue to be
 * active.
 */
export const TRANSLATION_REVERIFY_BACKOFF_MS = [300_000, 900_000, 3_600_000] as const;
const REVERIFY_SAMPLE = 'Hello';
/** Per language: the next step of its schedule. Present while a schedule is running or spent. */
const reverifyStep = new Map<string, number>();
const reverifyTimers = new Set<ReturnType<typeof setTimeout>>();

// RESIDUAL RISK: a language verified on this device in an EARLIER launch is
// eligible too. Its pack was installed then; if the OS has since evicted it, a
// re-verify can present Apple's download sheet at that moment, unasked.
function canQuietlyReverify(targetLangCode: string): boolean {
    return verifiedLanguages.has(targetLangCode) || isDeviceVerifiedLanguage(targetLangCode);
}

void loadDeviceVerifiedLanguages();

/**
 * The once-per-launch re-verify of the saved language failed (not
 * permanently). For a language this device has translated into before, keep
 * the probe's NON-permanent breaker block, so text shows its failed glyph and
 * the quiet re-verify backoff recovers it. For one it never has, lift the
 * block: it stays gated (English, no glyph, no automatic calls) until the
 * reader's own language-switch probe. The probe path is never re-run here.
 */
export async function noteLaunchVerifyFailed(targetLangCode: string): Promise<void> {
    await loadDeviceVerifiedLanguages();
    const blocked = blockedLanguages.get(targetLangCode);
    if (blocked?.permanent) return;
    if (!isDeviceVerifiedLanguage(targetLangCode)) {
        clearTranslationFailuresFor(targetLangCode);
        return;
    }
    if (!blocked) blockLanguage(targetLangCode, 'launch verify failed', false);
    else if (!reverifyStep.has(targetLangCode)) scheduleQuietReverify(targetLangCode, 0);
}

function scheduleQuietReverify(targetLangCode: string, step: number): void {
    const wait = TRANSLATION_REVERIFY_BACKOFF_MS[step];
    if (wait === undefined) return;
    reverifyStep.set(targetLangCode, step);
    const timer = setTimeout(() => {
        reverifyTimers.delete(timer);
        whenQueueActive(() => runQuietReverify(targetLangCode, step));
    }, wait);
    reverifyTimers.add(timer);
}

function whenQueueActive(run: () => void): void {
    if (isTranslationQueueActive()) {
        run();
        return;
    }
    const unsubscribe = subscribeQueueActive(() => {
        if (!isTranslationQueueActive()) return;
        unsubscribe();
        run();
    });
}

function runQuietReverify(targetLangCode: string, step: number): void {
    const blocked = blockedLanguages.get(targetLangCode);
    if (!blocked || blocked.permanent) {
        // Lifted some other way: a later block starts a fresh schedule.
        reverifyStep.delete(targetLangCode);
        return;
    }
    void enqueueTranslationTask(async (ctx) => {
        try {
            const raw = await callNativeWithTimeout(
                REVERIFY_SAMPLE,
                assumedSourceLangCode(),
                targetLangCode,
                TRANSLATE_CALL_TIMEOUT_MS,
                ctx,
            );
            if (typeof raw === 'string') {
                reverifyStep.delete(targetLangCode);
                recordTranslationSuccess(targetLangCode);
                return;
            }
        } catch (err) {
            logger.warn('[TranslationService] Quiet re-verify failed; the language stays blocked', {
                targetLangCode,
                step,
                error: err instanceof Error ? err.message : String(err),
            });
        }
        scheduleQuietReverify(targetLangCode, step + 1);
    }, { epoch: null, label: `${targetLangCode}:reverify` });
}

function blockLanguage(
    targetLangCode: string,
    message: string | null,
    permanent: boolean,
    deviceUnsupported = false,
): void {
    if (blockedLanguages.has(targetLangCode)) return;
    if (!permanent && !reverifyStep.has(targetLangCode) && canQuietlyReverify(targetLangCode)) {
        scheduleQuietReverify(targetLangCode, 0);
    }
    blockedLanguages.set(targetLangCode, {
        targetLangCode,
        lastError: message,
        permanent,
        deviceUnsupported,
    });
    logger.warn('[TranslationService] Translation blocked for language', {
        targetLangCode,
        permanent,
        deviceUnsupported,
        lastError: message,
    });
    notifyAvailabilityChanged();
}

/** Failures tolerated before the language is blocked, given what we know. */
function failureThresholdFor(targetLangCode: string): number {
    return verifiedLanguages.has(targetLangCode)
        ? VERIFIED_TRANSLATION_FAILURE_THRESHOLD
        : TRANSLATION_FAILURE_THRESHOLD;
}

function recordTranslationFailure(targetLangCode: string, message: string | null): void {
    const next = (failureCounts.get(targetLangCode) ?? 0) + 1;
    failureCounts.set(targetLangCode, next);
    if (next < failureThresholdFor(targetLangCode)) return;
    blockLanguage(targetLangCode, message, false);
}

/** True when we have stopped calling the OS translator for this language. */
export function isTranslationBlocked(targetLangCode: string): boolean {
    return blockedLanguages.has(targetLangCode);
}

export function getTranslationFailure(targetLangCode: string): TranslationFailureState | null {
    return blockedLanguages.get(targetLangCode) ?? null;
}

/** Full reset — kept for tests and for a hard "start over" only. */
export function clearTranslationFailures(): void {
    const hadBlocked = blockedLanguages.size > 0;
    blockedLanguages.clear();
    failureCounts.clear();
    for (const entry of textAttempts.values()) if (entry.timer) clearTimeout(entry.timer);
    const keys = [...textAttempts.keys()];
    textAttempts.clear();
    keys.forEach(notifyFailed);
    if (hadBlocked) notifyAvailabilityChanged();
}

/**
 * Clear the breaker for ONE language.
 *
 * This is what a language switch uses, not {@link clearTranslationFailures}.
 * The difference matters on the reverting path: an attempt that fails must
 * leave the language the user is going BACK to exactly as it was, and the
 * whole-map clear wiped that too — so a revert could silently un-block a
 * language that had genuinely failed, and the feed would start calling out
 * again for something already known to be broken.
 */
export function clearTranslationFailuresFor(targetLangCode: string): void {
    const hadBlocked = blockedLanguages.delete(targetLangCode);
    failureCounts.delete(targetLangCode);
    forgetTextAttemptsFor(targetLangCode);
    if (hadBlocked) notifyAvailabilityChanged();
}

export function subscribeTranslationAvailability(listener: () => void): () => void {
    availabilityListeners.add(listener);
    return () => {
        availabilityListeners.delete(listener);
    };
}

/**
 * Reactive read of the breaker for one language. `useSyncExternalStore` (not
 * zustand) because the breaker lives in this module and `app-language-store`
 * already imports from here — putting it in the store would make the
 * dependency circular.
 */
export function useTranslationBlocked(targetLangCode: string): TranslationFailureState | null {
    return useSyncExternalStore(
        subscribeTranslationAvailability,
        () => blockedLanguages.get(targetLangCode) ?? null,
        () => null,
    );
}

/**
 * True once this language has produced at least one successful translation
 * this session — i.e. the assets are installed and the native-call gate below
 * is open for it.
 */
export function isTranslationVerified(targetLangCode: string): boolean {
    return verifiedLanguages.has(targetLangCode);
}

/**
 * Reactive read of "nothing will be translated into this language right now",
 * for whichever reason. The render surfaces want exactly this one boolean:
 * blocked and gated look identical on screen (English text, no call), and
 * treating them separately in every component invited them to drift.
 */
export function useTranslationSuppressed(targetLangCode: string): boolean {
    return useSyncExternalStore(
        subscribeTranslationAvailability,
        () => blockedLanguages.has(targetLangCode) || isNativeCallGated(targetLangCode),
        () => true,
    );
}

/** Test seam — clears every module-level translation state. */
export function __resetTranslationStateForTests(): void {
    failureCounts.clear();
    for (const entry of textAttempts.values()) if (entry.timer) clearTimeout(entry.timer);
    textAttempts.clear();
    reverifyTimers.forEach(clearTimeout);
    reverifyTimers.clear();
    reverifyStep.clear();
    __resetDeviceVerifiedLanguagesForTests();
    interest.clear();
    failedListeners.clear();
    joinable.clear();
    abandoned.clear();
    detections.clear();
    blockedLanguages.clear();
    verifiedLanguages.clear();
    availabilityListeners.clear();
    probeTimedOut.clear();
    probeErrors.clear();
    __resetTranslationQueueForTests();
}

// ─────────────────────────────────────────────────────────────────────────────
// The native-call gate
// ─────────────────────────────────────────────────────────────────────────────
//
// On iOS, EVERY native call for a language whose assets are not installed
// presents Apple's system download sheet from inside the call. The breaker
// above caps how many of those can happen; this gate stops all but ONE of them
// happening at all.
//
// Rule: for an unverified iOS target language, the ONLY caller allowed to
// reach the native module is {@link probeTranslationLanguage} — one deliberate
// gesture, one call, one sheet, at a moment the UI is explaining. Every other
// caller (i.e. every <TranslatableDynamic> on screen) returns null without
// calling out, and renders the server-side English it already holds.
//
// This is what makes a language switch structurally safe. Before it, switching
// language invalidated the translation cache and every mounted node re-fired in
// one effect flush: N queued native calls, back to back, racing the picker
// modal's dismissal animation. Capping that at two failures made it survivable;
// capping it at one deliberate call makes it correct — and it holds whatever
// the underlying native fault turns out to be, because there is no longer a
// second call to collide with the first.
//
// Android is not gated: ML Kit downloads models silently with no system UI, so
// there is no sheet to storm and nothing to protect.

function isNativeCallGated(targetLangCode: string): boolean {
    if (Platform.OS !== 'ios') return false;
    if (targetLangCode === 'en') return false;
    // ML Kit shows no sheet, so there is nothing to verify before asking.
    // A missing model is a download, not a call: skip (no block, no glyph) until it lands; the models store notifies.
    if (mlkitFeed(targetLangCode)) return !modelsOnPhone(['en', mlkitCodeOf(targetLangCode) as string]);
    return !verifiedLanguages.has(targetLangCode);
}

/**
 * Whether this device has an on-device translator at all.
 *
 * The iOS Simulator does not: Apple's Translation framework resolves the
 * language pair, then fails the whole request with "Translation isn't
 * supported on the current device" (TranslationErrorDomain Code=11), for every
 * language, however many assets the runtime reports as installed. `isDevice`
 * is the honest test for that, and it is a CAPABILITY check, not a build-type
 * check: a release build on a simulator behaves exactly the same, and on real
 * hardware the branch never fires.
 */
export function deviceCanTranslate(): boolean {
    if (Platform.OS !== 'ios') return true;
    return Device.isDevice !== false;
}

// Native translation calls are serialized and PRIORITISED by the scheduler in
// `lib/translation-queue` — one in flight at a time (the OS cancels concurrent
// translation sessions, and the vendored module has ONE shared
// hostingController), dispatched nearest-the-viewport first, dropped before
// dispatch when the route or page they were queued for is gone or the app went
// to the background, and BATCHED: texts queued for the same language go as one
// keyed native call (runTranslationBatch). The same text asked twice joins the
// call already queued or running.
//
// What a caller is told, and what counts:
//  - ok: translated. Also a late answer after the 20s timeout reaches the late
//    sink (the app language store's cache) instead of being dropped.
//  - failed: a native attempt was made and failed. Counts once per text toward
//    the breaker (single calls only, never a batch or a timeout) and toward the
//    text's retry budget (one retry, then failed with no native call).
//  - skipped: no native call (gate, breaker, unsupported language or device).
//  - dropped: never asked, or it failed while the app was away. Costs nothing.

// Delays (ms) between retry attempts, for a CANCELLED call only (the shared
// controller overwritten, or the session torn down): a short pause is enough to
// recover. Any other error is deterministic for that text and fails at once.
// Never after a timeout: the abandoned call is still running, and a retry
// would overlap it on the shared controller.
const TRANSLATE_RETRY_DELAYS_MS = [200, 600, 1800] as const;

// No in-call retries. Used on iOS for a language we have never successfully
// translated into, because there every attempt against missing assets
// re-presents Apple's download sheet. The transient cancellation the
// ladder exists for still recovers: a single failure is below
// TRANSLATION_FAILURE_THRESHOLD, so the next request gets a clean second try.
const NO_RETRY_DELAYS_MS = [] as const;

/** The one error worth retrying inside the slot. A timeout is not one. */
function isTransientTranslationError(err: unknown): boolean {
    if (err instanceof TranslationTimeoutError) return false;
    return /cancel/i.test(err instanceof Error ? err.message : String(err));
}

function retryDelaysFor(targetLangCode: string): readonly number[] {
    if (Platform.OS === 'ios' && !verifiedLanguages.has(targetLangCode)) {
        return NO_RETRY_DELAYS_MS;
    }
    return TRANSLATE_RETRY_DELAYS_MS;
}

/**
 * Ceiling on a single native call for ordinary (non-probe) translation.
 *
 * `onTranslateTask` has no cancellation and no timeout of its own, and the
 * vendored Swift can leak its continuation — it installs the SwiftUI view
 * (which starts translating on `onAppear`) BEFORE it assigns the `onError`
 * handler inside `withCheckedThrowingContinuation`, so an error that lands in
 * that window resumes nothing and the promise never settles. Every caller
 * shares one serial `queue`, so one such call would wedge translation
 * app-wide, permanently, with no error anywhere. This is the guard.
 */
const TRANSLATE_CALL_TIMEOUT_MS = 20_000;

/**
 * How long AFTER its JS timeout the queue's one slot stays held for a native
 * call that has not settled. The caller is answered at the timeout (it shows
 * English), but the call is still running on the module's shared
 * hostingController, and dispatching the next one would overwrite it (a later
 * dismiss of the old call removes the new one's controller). The slot frees
 * when the call settles or at this ceiling, whichever is first; the ceiling
 * exists because the vendored Swift can leak its continuation and never
 * settle. Measured from the timeout, so a 90s probe is held too. Set it to 0
 * to free the slot at the timeout again.
 */
export const NATIVE_SETTLE_CEILING_MS = 45_000;

/**
 * Ceiling on a probe. Much longer, because a probe legitimately holds the
 * native call open for as long as Apple's sheet is up AND the pack is
 * downloading — that whole wait happens inside the one call.
 *
 * Holding the shared queue for this long is safe precisely because of the gate
 * above: while a language is unverified nothing else may issue a native call
 * anyway, so there is nothing queued behind the probe to starve.
 */
export const TRANSLATION_PROBE_TIMEOUT_MS = 90_000;

/** A probe failure faster than this is the OS, not a reader dismissing a sheet. */
export const PROBE_FAST_FAIL_MS = 1500;
/** Pause before the one retry of a fast probe failure. */
const PROBE_FAST_FAIL_RETRY_MS = 1000;

/**
 * Ceiling for the ONE non-gesture probe: the once-per-launch re-verify in
 * `TranslationUnavailablePrompt`, which asks the OS to confirm a language
 * whose pack was already installed in a previous session.
 *
 * Deliberately shorter than {@link TRANSLATION_PROBE_TIMEOUT_MS}. That longer
 * ceiling is justified by what sits on top of it — a spinner, a cancel
 * button, copy that tells the user to stay and why — for the one deliberate
 * gesture that may need to hold the wait open for a real download. The
 * re-verify has none of that: it fires silently on mount, with
 * `TRANSLATION_CONCURRENCY = 1` meaning it holds the app's only native slot
 * the whole time (and past its timeout, up to NATIVE_SETTLE_CEILING_MS more), so every on-screen `<TranslatableDynamic>` renders English
 * for as long as this runs. A pack that doesn't finish in this window simply
 * isn't verified THIS session — the language falls back to English same as
 * any other unverified one, and a late success still marks it verified via
 * the `call.then` handler in {@link callNativeWithTimeout}, so the NEXT
 * launch's re-verify (or a deliberate retry from the unavailable-translation
 * prompt, which uses the full gesture ceiling) picks it up for free.
 */
export const TRANSLATION_STARTUP_VERIFY_TIMEOUT_MS = 20_000;

/**
 * Where a translation that lands AFTER its JS timeout goes. The caller already
 * got `failed`, but the OS did the work, so the text is kept rather than
 * thrown away. A setter, not an import: `app-language-store` (which owns the
 * cache) imports this module, so importing it back would close a cycle.
 */
export type LateTranslationSink = (text: string, targetLangCode: string, translated: string, source?: string | null) => void;
let lateTranslationSink: LateTranslationSink | null = null;

export function setLateTranslationSink(sink: LateTranslationSink | null): void {
    lateTranslationSink = sink;
}

function deliverLate(text: string, targetLangCode: string, translated: string, source: string | null = null): void {
    try {
        lateTranslationSink?.(text, targetLangCode, translated, source);
    } catch {
        // a cache write must never break the native completion path
    }
}

class TranslationTimeoutError extends Error {
    constructor(ms: number) {
        super(`Translation call exceeded ${ms}ms`);
        this.name = 'TranslationTimeoutError';
    }
}

/**
 * Race one native call against a timeout.
 *
 * A timed-out call is ABANDONED, not cancelled — nothing can cancel it. So the
 * original promise keeps a handler attached: a late success still marks the
 * language verified, and its text goes to the late sink
 * ({@link setLateTranslationSink}) instead of being dropped.
 */
/** One native request: a single string, or a batch keyed "0".."n-1" (see {@link runTranslationBatch}). */
type NativeInput = string | Record<string, string>;
/** The source each text of a native call is keyed by (the caller's, not the detected one). */
type KeySourceOf = (text: string) => string | null;
const NO_KEY_SOURCE: KeySourceOf = () => null;

/** Read one keyed answer of a batch. Missing or not a string means that item failed. */
function keyedAnswer(raw: unknown, key: string): string | null {
    if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const value = (raw as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : null;
}

/**
 * Native calls abandoned at their JS timeout but still open, per (text,
 * language), each resolving to that text's answer or null when the call
 * settles or the ceiling passes. A re-ask awaits it rather than putting a
 * second call on the shared controller.
 */
const abandoned = new Map<string, Promise<string | null>>();

function rememberAbandoned(input: NativeInput, targetLangCode: string, settled: Promise<unknown>, keySourceOf: KeySourceOf): void {
    const texts: [string, (raw: unknown) => string | null][] = typeof input === 'string'
        ? [[input, (raw) => (typeof raw === 'string' ? raw : null)]]
        : Object.keys(input).map((key) => [input[key], (raw) => keyedAnswer(raw, key)]);
    for (const [text, answerOf] of texts) {
        const key = textKey(text, targetLangCode, keySourceOf(text));
        const answer = settled.then(answerOf);
        abandoned.set(key, answer);
        void answer.then(() => {
            if (abandoned.get(key) === answer) abandoned.delete(key);
        });
    }
}

function callNativeWithTimeout(
    input: NativeInput,
    sourceLangCode: string,
    targetLangCode: string,
    timeoutMs: number,
    ctx?: TranslationTaskContext,
    // false for page batches: their late answers must not touch the feed's verified set, cache or abandoned map
    feed = true,
    keySourceOf: KeySourceOf = NO_KEY_SOURCE,
): Promise<unknown> {
    const call: Promise<{ translatedTexts?: unknown } | undefined> = feed && mlkitFeed(targetLangCode) ? mlkitFeedCall(input, targetLangCode, sourceLangCode) : onTranslateTask({
        input,
        // The app's canonical code is NOT always what the native translator
        // accepts — see nativeTargetLangCode. Every other use of
        // `targetLangCode` in this module (the block map, the verified set,
        // the failure counters) deliberately keeps the canonical code, so the
        // conversion happens here and nowhere else.
        targetLangCode: nativeTargetLangCode(targetLangCode),
        sourceLangCode,
        // Required on Android: the Kotlin bridge rejects undefined
        // values for these keys. iOS ignores them.
        requiresWifi: false,
        requireCharging: false,
        // The wrapper forwards this key even when unset, and Android fails
        // every call on the undefined. Android ignores the value; iOS keeps
        // its own default, so it is sent there only when set.
        ...(Platform.OS === 'android' ? { preferredStrategy: 'lowLatency' as const } : {}),
    });

    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    call.then(
        (result) => {
            // Keyed on the timer firing, not on the race below settling: this
            // handler is attached first, so on an ordinary success it runs
            // BEFORE the race settles, and that check logged every instant
            // success as late.
            if (!timedOut || !feed) return;
            // Landed after we gave up. Record the verification and hand each
            // text to the sink, so the next render reads it from the cache.
            const raw = result?.translatedTexts;
            const late: [string, string][] = typeof input === 'string'
                ? (typeof raw === 'string' ? [[input, raw]] : [])
                : Object.keys(input).flatMap((key): [string, string][] => {
                    const answer = keyedAnswer(raw, key);
                    return answer == null ? [] : [[input[key], answer]];
                });
            if (late.length === 0) return;
            logger.info('[TranslationService] Late translation success after timeout', {
                targetLangCode,
                texts: late.length,
            });
            recordTranslationSuccess(targetLangCode);
            for (const [text, translated] of late) deliverLate(text, targetLangCode, translated, keySourceOf(text));
        },
        () => {
            // Late failure: a timeout is never counted, and neither is this.
        },
    );

    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            timedOut = true;
            if (ctx && NATIVE_SETTLE_CEILING_MS > 0) {
                // `undefined` when the call failed or the ceiling passed first.
                const settled: Promise<unknown> = Promise.race([
                    call.then((r) => r?.translatedTexts, () => undefined),
                    new Promise((r) => setTimeout(() => r(undefined), NATIVE_SETTLE_CEILING_MS)),
                ]);
                ctx.holdSlotUntil(settled);
                if (feed) rememberAbandoned(input, targetLangCode, settled, keySourceOf);
            }
            reject(new TranslationTimeoutError(timeoutMs));
        }, timeoutMs);
    });

    return Promise.race([call, timeout]).then(
        (result) => {
            if (timer) clearTimeout(timer);
            return (result as { translatedTexts?: unknown } | undefined)?.translatedTexts;
        },
        (err) => {
            if (timer) clearTimeout(timer);
            throw err;
        },
    );
}

/**
 * True when no native call may be made for this language right now. Checked at
 * the head of the queue for a single call and once for a whole batch (every
 * check here is per language, so it is the same answer for each text in it).
 */
function nativeCallRefused(targetLangCode: string, isProbe: boolean): boolean {
    // Checked HERE, at the head of the queue — NOT when translateText was
    // called. A language switch fires every mounted <TranslatableDynamic>
    // in one effect flush, so all N calls are already queued before the
    // first failure lands; a call-time check would let every one of them
    // reach the native module and present its own sheet.
    // Not for a probe: it cleared this language's block when it was asked.
    // An older probe that timed out blocks the language while this one waits
    // for the slot (held until that call settles, or NATIVE_SETTLE_CEILING_MS
    // after its timeout), and that verdict must not veto the reader's retry.
    if (!isProbe && blockedLanguages.has(targetLangCode)) return true;

    // The two "this can never work" checks come BEFORE the gate, not
    // after. Both are pure and free, and both need to RECORD their verdict
    // — the permanent block is what the article notices and the
    // unavailable prompt read to explain themselves. Gating first would
    // silently swallow the verdict and leave the UI with nothing to say.
    //
    // A language the OS cannot translate into will never succeed, and a
    // doomed attempt still costs the user a sheet before it fails.
    if (!canTranslateIntoLanguage(targetLangCode)) {
        blockLanguage(targetLangCode, 'unsupported-target-language', true);
        return true;
    }

    // Same reasoning, one level up: no translator on this device at all.
    if (!deviceCanTranslate()) {
        blockLanguage(targetLangCode, 'device-cannot-translate', true, true);
        return true;
    }

    // THE GATE. An unverified iOS language may only be reached by the
    // probe. Everything else falls back to the English it already has,
    // silently and without a native call — see the block comment above
    // isNativeCallGated.
    return !isProbe && isNativeCallGated(targetLangCode);
}

/**
 * The source the native call declares when nothing says what the text is written in and nothing could
 * detect it: English on iOS (this app's titles are English), 'auto' on Android (the Kotlin bridge runs its
 * own language ID; iOS has no 'auto' and would show its own "select a language" sheet).
 */
function assumedSourceLangCode(): string {
    return Platform.OS === 'android' ? 'auto' : 'en';
}

/** Same language; Simplified and Traditional Chinese are two. */
function sameLanguage(a: string, b: string): boolean {
    const ca = canonicalizeLanguageCode(a) ?? a;
    const cb = canonicalizeLanguageCode(b) ?? b;
    if (ca === cb) return true;
    const primary = primarySubtag(ca);
    return primary !== 'zh' && primary === primarySubtag(cb);
}

/** Whether this phone's translator for the target can read the source language at all. */
function canTranslateFrom(source: string, targetLangCode: string): boolean {
    if (Platform.OS === 'android') return canTranslateIntoLanguage(source);
    if (mlkitFeed(targetLangCode)) return mlkitCodeOf(source) !== null;
    return appleSupportsLanguage(source);
}

/** The source code the native module takes: ML Kit's own on iOS ML Kit, the bare subtag on Android. */
function nativeSourceCode(source: string, targetLangCode: string): string {
    if (Platform.OS === 'android') return primarySubtag(canonicalizeLanguageCode(source) ?? source);
    if (mlkitFeed(targetLangCode)) return mlkitCodeOf(source) as string;
    return canonicalizeLanguageCode(source) ?? source;
}

const MAX_DETECTIONS = 2000;
/** What detectLanguage said per text (null: it could not tell), bounded, oldest out first. */
const detections = new Map<string, string | null>();

async function detectSource(text: string, fresh = false): Promise<string | null> {
    if (!fresh && detections.has(text)) return detections.get(text) as string | null;
    const found = await detectLanguage(text.slice(0, 300));
    const lang = found && found !== 'und' ? found : null;
    detections.delete(text);
    detections.set(text, lang);
    if (detections.size > MAX_DETECTIONS) detections.delete(detections.keys().next().value as string);
    return lang;
}

/** What a native call needs to know about the text's source. `assumed`: nothing said or detected it. */
interface ResolvedSource {
    readonly code: string;
    readonly assumed: boolean;
}
/** The text is already in the target language: no call. */
const SAME = Symbol('mera.translation.same');
/** This phone cannot translate from the text's language (or the translator only echoes it): show it as written. */
const UNTRANSLATABLE = Symbol('mera.translation.untranslatable');
type Untranslatable = typeof UNTRANSLATABLE;

/** The native code for a known source, kicking its model download when ML Kit lacks it (never awaited here: this runs in the slot). */
function readySourceCode(source: string, targetLangCode: string): string | Untranslatable | Skipped {
    if (!canTranslateFrom(source, targetLangCode)) return UNTRANSLATABLE;
    const code = nativeSourceCode(source, targetLangCode);
    if (mlkitFeed(targetLangCode) && !modelsOnPhone([code])) {
        void getModel(code, { urgent: true });
        return SKIPPED;
    }
    return code;
}

/**
 * Run inside the one slot, so a detection is never parallel native work. `given` is the caller's
 * language; without one the text is detected (cached), and a text nothing can place keeps today's
 * assumption.
 */
async function resolveSource(
    text: string,
    targetLangCode: string,
    given: string | null,
    isProbe: boolean,
): Promise<ResolvedSource | typeof SAME | Untranslatable | Skipped> {
    const lang = given ?? (isProbe ? null : await detectSource(text));
    if (!lang) return { code: assumedSourceLangCode(), assumed: true };
    if (sameLanguage(lang, targetLangCode)) return SAME;
    const code = readySourceCode(lang, targetLangCode);
    return typeof code === 'string' ? { code, assumed: false } : code;
}

/** A translator that answers with its input has not translated it. */
const echoes = (text: string, answer: string): boolean => answer.trim() === text.trim();

/** After an echo from an assumed source: a different language the text detects as now, or null. */
async function redetectSource(text: string, targetLangCode: string, usedCode: string): Promise<string | null> {
    const lang = await detectSource(text, true);
    if (!lang || sameLanguage(lang, targetLangCode) || !canTranslateFrom(lang, targetLangCode)) return null;
    return nativeSourceCode(lang, targetLangCode) === usedCode ? null : lang;
}

export type TranslationProbeOutcome =
    /** The OS translated the sample. Assets are installed; the gate is open. */
    | 'success'
    /** The OS refused or errored. Could be a failed download, could be transient. */
    | 'failed'
    /** We gave up waiting. The download may yet finish in the background. */
    | 'timeout'
    /** This device has no on-device translator at all (see deviceCanTranslate). */
    | 'device-unsupported'
    /** This OS version has no translator for this language. */
    | 'language-unsupported'
    /** The reader closed the download sheet. Their choice: nothing is blocked
     *  and no error is owed; the next probe asks again. */
    | 'cancelled';

/**
 * Ask the OS, once, whether it can translate into this language — and let it
 * present its download sheet while it finds out.
 *
 * THIS IS THE ONLY CALL THAT MAY PRESENT APPLE'S SHEET. It exists so that the
 * sheet appears at exactly one moment: right after a deliberate gesture, with
 * a screen on the other side explaining what is happening and offering a way
 * out. Everything else in this module exists to protect that moment.
 *
 * Callers must ensure no other view controller is being presented or dismissed
 * when this runs — see the picker screens, which wait for their modal's
 * `onDismiss` before probing.
 *
 * The outcome is REPORTED, not just recorded: the caller is showing the user a
 * spinner and owes them an answer. A successful probe still goes through the
 * normal success path, so the language enters `verifiedLanguages` and the gate
 * opens for the rest of the session.
 */
export async function probeTranslationLanguage(
    targetLangCode: string,
    timeoutMs: number = TRANSLATION_PROBE_TIMEOUT_MS,
): Promise<TranslationProbeOutcome> {
    if (targetLangCode === 'en') return 'success';

    // A stale block from an earlier attempt this session would short-circuit
    // the probe at the head of the queue and no sheet would ever appear —
    // which is the exact bug this whole path exists to fix. Clear THIS
    // language only; the one we may have to revert to must survive intact.
    clearTranslationFailuresFor(targetLangCode);

    if (!canTranslateIntoLanguage(targetLangCode)) {
        blockLanguage(targetLangCode, 'unsupported-target-language', true);
        clearDeviceVerifiedLanguage(targetLangCode);
        return 'language-unsupported';
    }

    if (!deviceCanTranslate()) {
        blockLanguage(targetLangCode, 'device-cannot-translate', true, true);
        clearDeviceVerifiedLanguage(targetLangCode);
        return 'device-unsupported';
    }

    const started = Date.now();
    let translated = await translateText('Hello', targetLangCode, {
        isProbe: true,
        timeoutMs,
    });
    // Closing Apple's sheet ends the call "cancelled". A decline is never
    // retried and never blocks the language: the reader's next tap asks again.
    if (translated == null && /cancel/i.test(probeErrors.get(targetLangCode) ?? '')) return 'cancelled';
    // After a (re)start the first native call can fail at once with "Unable to
    // Translate" for a pack that IS installed, and the next call succeeds
    // (owner's iPhone, navx2). Blocking on that put the "may still be
    // downloading" card up on every start. A failure this fast cannot be the
    // reader declining Apple's sheet, so it earns one quiet retry first.
    if (
        translated == null
        && !probeTimedOut.get(targetLangCode)
        && Date.now() - started < PROBE_FAST_FAIL_MS
    ) {
        await sleep(PROBE_FAST_FAIL_RETRY_MS);
        translated = await translateText('Hello', targetLangCode, { isProbe: true, timeoutMs });
    }
    if (translated != null) return 'success';

    // ONE failed probe blocks the language, rather than counting toward the
    // threshold. The probe is the deliberate, isolated attempt — its verdict
    // is conclusive enough to act on, and being blocked is what gives the UI
    // something to SAY (the red translate icon, the unavailable prompt).
    // Leaving it merely counted would put the app back in the state the user
    // reported: no sheet, no translation, and no explanation.
    //
    // It is not a latch: the next probe clears it before it runs.
    blockLanguage(targetLangCode, probeErrors.get(targetLangCode) ?? null, false);
    return probeTimedOut.get(targetLangCode) ? 'timeout' : 'failed';
}

// Per-language, NOT single globals: a startup probe and a picker probe can be
// in flight against different languages, and a shared slot would let one of
// them report the other's failure reason to the user.
const probeTimedOut = new Map<string, boolean>();
const probeErrors = new Map<string, string | null>();

export interface TranslateOptions {
    /** Marks the one caller allowed through the gate. Defaults to false. */
    readonly isProbe?: boolean;
    readonly timeoutMs?: number;
    /**
     * Queue priority — LOWER dispatches sooner. Callers that know where their
     * text sits on screen should pass `visibilityPriority(measuredY)`; the
     * default 0 means "as soon as the queue reaches you".
     */
    readonly priority?: number;
    /**
     * Set false to exempt this call from route-epoch dropping. Defaults to true
     * for ordinary calls; the probe is exempt automatically.
     */
    readonly epochScoped?: boolean;
    /**
     * Checked at DISPATCH: when it answers false the call is not made and the
     * caller gets 'dropped'. The service's own retries use it so that their
     * gate is the reader's interest, not the route.
     */
    readonly onlyWhile?: () => boolean;
    /**
     * The language `text` is written in, when the caller knows it. Without it the service detects it
     * inside the slot. Part of every per-text key (failures, joins, abandoned calls).
     */
    readonly source?: string | null;
}

/**
 * Why a translation call ended.
 *
 * `skipped` is NOT a failure either: no native call was made (gate, breaker,
 * unsupported language or device), so nothing about this TEXT was learned.
 *
 * `untranslatable` is NOT a failure either: this phone cannot translate from the text's language, or its
 * translator only echoed the text. Show it as written, with no glyph and no retry; nothing is cached.
 *
 * `dropped` is NOT a failure and must never be treated as one: the route moved
 * on before the call was ever made, so the text is exactly as translatable as
 * it was a moment ago. A caller that latches on `dropped` (as a naive "we tried
 * and got nothing" would) leaves the node showing English for the rest of the
 * session — see TranslatableDynamic, which clears its fired-latch on it.
 */
export type TranslationOutcome = 'ok' | 'failed' | 'dropped' | 'skipped' | 'untranslatable';

/** No native attempt was made: the language is gated (unverified on iOS), unsupported, the device cannot
 *  translate, or the breaker is open. Distinct from `failed`, which means a native attempt was made and its
 *  final outcome failed; only `failed` is a per-text failure. */
const SKIPPED = Symbol('mera.translation.skipped');
type Skipped = typeof SKIPPED;

export interface TranslationResult {
    readonly status: TranslationOutcome;
    /** Non-null only when `status === 'ok'`. */
    readonly text: string | null;
}

/**
 * Translate a single text string, reporting WHY it ended. Never rejects.
 *
 * Prefer this over {@link translateText} anywhere the caller keeps per-node
 * "already tried" state.
 */
export function translateTextDetailed(
    text: string,
    targetLangCode: string,
    options: TranslateOptions = {},
): Promise<TranslationResult> {
    const isProbe = options.isProbe === true;
    const timeoutMs = options.timeoutMs
        ?? (isProbe ? TRANSLATION_PROBE_TIMEOUT_MS : TRANSLATE_CALL_TIMEOUT_MS);
    const keySource = normalizeSource(options.source);
    // A known source whose ML Kit model is not on the phone downloads through the models store, here,
    // never from inside the slot; the call then goes on as if it had been there.
    if (!isProbe && keySource && mlkitFeed(targetLangCode) && canTranslateIntoLanguage(targetLangCode)
        && !sameLanguage(keySource, targetLangCode) && canTranslateFrom(keySource, targetLangCode)
        && !modelsOnPhone([nativeSourceCode(keySource, targetLangCode)])) {
        return getModel(nativeSourceCode(keySource, targetLangCode), { urgent: true }).then((got): Promise<TranslationResult> =>
            got ? translateTextDetailed(text, targetLangCode, options) : Promise.resolve({ status: 'skipped', text: null }));
    }
    if (isProbe) {
        probeTimedOut.set(targetLangCode, false);
        probeErrors.set(targetLangCode, null);
    } else {
        // Exhausted, or asked before its retry is due: failed at once, no
        // native call, and the schedule does not move.
        const entry = textAttempts.get(textKey(text, targetLangCode, keySource));
        if (entry?.lastFailed && (entry.dueAt == null || Date.now() < entry.dueAt)) {
            return Promise.resolve({ status: 'failed', text: null });
        }
    }
    // The same text asked again while its call is still queued or running
    // joins that call instead of queueing a second one.
    const joinKey = isProbe ? null : textKey(text, targetLangCode, keySource);
    const joined = joinKey ? joinable.get(joinKey) : undefined;
    if (joined) return joined;
    // Its last call was abandoned at the timeout but is still open: take that
    // call's answer. A null answer is not a new attempt, so it costs no budget.
    const open = joinKey ? abandoned.get(joinKey) : undefined;
    if (open) {
        return open.then((answer): TranslationResult =>
            answer == null ? { status: 'failed', text: null } : { status: 'ok', text: answer });
    }

    const task = async (ctx: TranslationTaskContext): Promise<string | null | Skipped | Untranslatable | typeof DROPPED> => {
        // A failure that lands while the app is away, or on a call that spanned
        // a background, says nothing about the text: iOS tears translation
        // sessions down on backgrounding. It is a drop, and it never counts.
        if (options.onlyWhile && !options.onlyWhile()) return DROPPED;
        const generation = getTranslationBackgroundGeneration();
        const wasAway = (): boolean =>
            !isProbe
            && (!isTranslationQueueActive() || getTranslationBackgroundGeneration() !== generation);

        if (nativeCallRefused(targetLangCode, isProbe)) return SKIPPED;

        // The breaker is charged once per text, on its first failure: a text
        // retried after failing must not count again, or a few bad strings
        // retried in a row would block the whole language for the session.
        const chargeBreaker = (message: string | null): void => {
            if (isProbe || (textAttempts.get(textKey(text, targetLangCode, keySource))?.failed ?? 0) === 0) {
                recordTranslationFailure(targetLangCode, message);
            }
        };

        const retryDelays = retryDelaysFor(targetLangCode);
        const resolved = await resolveSource(text, targetLangCode, keySource, isProbe);
        if (resolved === SAME) return text;
        if (typeof resolved === 'symbol') return resolved;

        const runLoop = async (sourceLangCode: string): Promise<string | null | typeof DROPPED> => {
            for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
                try {
                    const raw = await callNativeWithTimeout(
                        text,
                        sourceLangCode,
                        targetLangCode,
                        timeoutMs,
                        ctx,
                        true,
                        () => keySource,
                    );
                    const translated = typeof raw === 'string' ? raw : null;
                    if (translated == null && wasAway()) return DROPPED;
                    if (translated == null) {
                        logger.warn('[TranslationService] Translation returned no text', {
                            textPreview: text.slice(0, 20),
                            sourceLangCode,
                            targetLangCode,
                            attempt,
                        });
                        // Counts as a failure: the caller gets nothing back, so
                        // repeating it for the next 40 strings helps no one.
                        if (isProbe) probeErrors.set(targetLangCode, 'translator returned no text');
                        chargeBreaker('translator returned no text');
                    } else {
                        recordTranslationSuccess(targetLangCode);
                    }
                    return translated;
                } catch (err) {
                    if (isProbe) {
                        probeErrors.set(
                            targetLangCode,
                            err instanceof Error ? err.message : String(err),
                        );
                        if (err instanceof TranslationTimeoutError) {
                            probeTimedOut.set(targetLangCode, true);
                        }
                    }
                    if (wasAway()) return DROPPED;
                    logger.warn('[TranslationService] Translation attempt failed', {
                        textPreview: text.slice(0, 20),
                        sourceLangCode,
                        targetLangCode,
                        attempt,
                        error: err instanceof Error ? err.message : String(err),
                        // The native module's own code (MODEL_DOWNLOAD_FAILED, LANGUAGE_ID_FAILED, ...).
                        code: (err as { code?: string } | null)?.code,
                    });
                    // Only a cancellation is retried: the shared controller being
                    // overwritten, or iOS tearing the session down. Any other error is
                    // the translator's answer for this text and fails at once, and a
                    // timeout is never retried (the abandoned call is still running
                    // on the shared controller and a retry would overlap it).
                    if (attempt < retryDelays.length && isTransientTranslationError(err)) {
                        await sleep(retryDelays[attempt]);
                    } else {
                        const message = err instanceof Error ? err.message : String(err);
                        if (err instanceof TranslationTimeoutError) {
                            // Expected and self-healing, not a bug: the module's own
                            // late-success handler (callNativeWithTimeout's `call.then`)
                            // still verifies the language if the pack finishes
                            // downloading after we gave up, and the probe path never
                            // blocks permanently on a timeout. A breadcrumb is the
                            // right weight — this must never page as an error.
                            logger.warn('[TranslationService] Translation timed out', {
                                textPreview: text.slice(0, 20),
                                sourceLangCode,
                                targetLangCode,
                                isProbe,
                            });
                            // A timeout never counts toward the breaker: the call may
                            // still succeed (late sink), and a slow pack is not a
                            // broken one.
                            return null;
                        } else if (isProbe && /cancelled/i.test(message)) {
                            // A cancelled probe is the reader dismissing Apple's
                            // download sheet: their choice, not a defect.
                            logger.warn('[TranslationService] Language probe cancelled', {
                                sourceLangCode,
                                targetLangCode,
                            });
                        } else if (/cancelled/i.test(message)) {
                            // The native bridge's "operation was cancelled" is NOT the
                            // user's cancel button — that path (useLanguageSwitch.cancel)
                            // never touches this promise. It is a native-module defect
                            // (expo-translate-text's shared hostingController, or the OS
                            // tearing down the translation session on backgrounding) that
                            // cannot be fixed from this repo. Kept at warning with a
                            // stable fingerprint so every occurrence groups into ONE
                            // issue rather than scattering across Hermes' unreliable
                            // culprits — this is the only signal a future native-side fix
                            // actually worked, so it must stay captured, just off the
                            // default error triage. Do not route this through the
                            // generic AbortError cancellation suppression in lib/logger —
                            // that rule is for inert cancellations nobody can act on, and
                            // this one is actionable evidence.
                            logger.captureException(err, {
                                level: 'warning',
                                fingerprint: ['translation-native-cancelled'],
                                extra: {
                                    message: '[TranslationService] Translation failed',
                                    textPreview: text.slice(0, 20),
                                    sourceLangCode,
                                    targetLangCode,
                                },
                            });
                        } else {
                            logger.error('[TranslationService] Translation failed', err as Error, {
                                textPreview: text.slice(0, 20),
                                sourceLangCode,
                                targetLangCode,
                                // The dev console prints extras but not the error's own message.
                                error: message,
                                code: (err as { code?: string } | null)?.code,
                            });
                        }
                        chargeBreaker(message);
                        return null;
                    }
                }
            }
            return null;
        };
        let answer = await runLoop(resolved.code);
        // The translator only handed the text back: wrong source, or nothing to translate. An assumed
        // source gets one more try with the language the text now detects as; anything else is shown as written.
        if (typeof answer === 'string' && !isProbe && echoes(text, answer)) {
            const other = resolved.assumed ? await redetectSource(text, targetLangCode, resolved.code) : null;
            const code = other ? readySourceCode(other, targetLangCode) : null;
            if (typeof code === 'symbol') return code;
            if (code) answer = await runLoop(code);
            if (typeof answer === 'string' && echoes(text, answer)) return UNTRANSLATABLE;
        }
        return answer;
    };

    // The probe is epoch-EXEMPT. It holds the queue for up to 90s while
    // Apple's download sheet is up, and a route change is entirely
    // plausible in that window (the picker modal dismissing is one). Drop
    // it and the language never verifies, the gate never opens, and
    // switching language silently stops working — a far worse outcome than
    // one call the user no longer needs.
    const epoch = isProbe || options.epochScoped === false ? null : getTranslationEpoch();
    const priority = isProbe ? PROBE_PRIORITY : (options.priority ?? 0);
    const label = `${targetLangCode}:${text.slice(0, 16)}`;
    const batchItem: BatchItem = { text, source: keySource, epoch, priority, label, task, onlyWhile: options.onlyWhile };
    const batch: TranslationBatchSpec<BatchItem> | undefined =
        isProbe || textAttempts.get(textKey(text, targetLangCode, keySource))?.noBatch
            ? undefined
            : {
                // A batch is one (source, target) pair; texts left to detection share one group and split in the slot.
                key: `${targetLangCode}|${timeoutMs}|${keySource ?? '?'}`,
                chars: text.length,
                payload: batchItem,
                run: (items, ctx) => runTranslationBatch(targetLangCode, timeoutMs, items, ctx),
            };

    if (joinKey) startAttempt(joinKey);
    const result = enqueueTranslationTask(task, { epoch, priority, label, batch }).then(
        (value): TranslationResult => {
            if (isDropped(value)) return { status: 'dropped', text: null };
            if (value === SKIPPED) return { status: 'skipped', text: null };
            if (value === UNTRANSLATABLE) {
                // Answered: an earlier failure must not keep the glyph on a text shown as written.
                if (!isProbe) recordTextSuccess(text, targetLangCode, keySource);
                return { status: 'untranslatable', text: null };
            }
            if (typeof value === 'string') {
                if (!isProbe) recordTextSuccess(text, targetLangCode, keySource);
                return { status: 'ok', text: value };
            }
            if (!isProbe) recordTextFailure(text, targetLangCode, keySource);
            return { status: 'failed', text: null };
        },
        // The task body catches everything already; this is the last net so a
        // caller can never be handed a rejected promise.
        (err): TranslationResult => {
            logger.warn('[TranslationService] Translation task rejected', {
                targetLangCode,
                error: err instanceof Error ? err.message : String(err),
            });
            return { status: 'failed', text: null };
        },
    );
    if (joinKey) {
        joinable.set(joinKey, result);
        void result.then(() => {
            if (joinable.get(joinKey) === result) joinable.delete(joinKey);
        });
    }
    return result;
}

/** What a batch needs to know about each of its texts, including how to send it alone. */
interface BatchItem {
    readonly text: string;
    /** The caller's source (the key), not the detected one. */
    readonly source: string | null;
    readonly epoch: number | null;
    readonly priority: number;
    readonly label: string;
    readonly task: (ctx: TranslationTaskContext) => Promise<unknown>;
    readonly onlyWhile?: () => boolean;
}

/**
 * Translate several texts for one language in ONE native call.
 *
 * The request is an index-keyed object, `{ "0": a, "1": b }`, never an array:
 * the Android bridge appends array results in COMPLETION order (each string
 * runs its own language-ID and translate chain), so an array answer can come
 * back with two cards' titles swapped. Both bridges answer an object by key.
 *
 * Per text: a keyed answer is a success (verified set, breaker reset). A key
 * that is missing, or a call that errors, sends each such text again ALONE
 * (marked noBatch for the session), so one bad string fails by itself and only
 * that single call's outcome counts toward the breaker. A timeout fails every
 * text without a retry and counts nothing; the late sink still catches each
 * answer by key. A failure while the app is away drops them all.
 */
async function runTranslationBatch(
    targetLangCode: string,
    timeoutMs: number,
    items: readonly BatchItem[],
    ctx: TranslationTaskContext,
): Promise<unknown[]> {
    // A member whose dispatch condition no longer holds (a retry nobody is
    // looking at) is dropped here, and the rest still go as one call.
    const live = items.filter((item) => !item.onlyWhile || item.onlyWhile());
    const answers = live.length === 0 ? [] : await runLiveBatch(targetLangCode, timeoutMs, live, ctx);
    return items.map((item) => {
        const at = live.indexOf(item);
        return at === -1 ? DROPPED : answers[at];
    });
}

async function runLiveBatch(
    targetLangCode: string,
    timeoutMs: number,
    items: readonly BatchItem[],
    ctx: TranslationTaskContext,
): Promise<unknown[]> {
    if (nativeCallRefused(targetLangCode, false)) return items.map(() => SKIPPED);
    const generation = getTranslationBackgroundGeneration();
    const alone = (item: BatchItem): Promise<unknown> => {
        attemptsFor(item.text, targetLangCode, item.source).noBatch = true;
        return enqueueTranslationTask(item.task, { epoch: item.epoch, priority: item.priority, label: item.label });
    };
    // Sources are settled in the slot (a detection is native work), then the texts go out one call per source.
    const answers: unknown[] = items.map(() => DROPPED);
    const groups = new Map<string, { assumed: boolean; at: number[] }>();
    for (const [i, item] of items.entries()) {
        const resolved = await resolveSource(item.text, targetLangCode, item.source, false);
        if (resolved === SAME) answers[i] = item.text;
        else if (typeof resolved === 'symbol') answers[i] = resolved;
        else {
            const group = groups.get(resolved.code) ?? { assumed: resolved.assumed, at: [] };
            group.at.push(i);
            groups.set(resolved.code, group);
        }
    }
    const keySourceOf: KeySourceOf = (text) => items.find((item) => item.text === text)?.source ?? null;
    let timedOut = false;
    for (const [code, group] of groups) {
        const members = group.at.map((i) => items[i]);
        // An abandoned call still holds the shared controller: nothing else goes out behind it.
        if (timedOut) continue;
        const input: Record<string, string> = {};
        members.forEach((item, k) => {
            input[String(k)] = item.text;
        });
        try {
            const raw = await callNativeWithTimeout(input, code, targetLangCode, timeoutMs, ctx, true, keySourceOf);
            for (const [k, item] of members.entries()) {
                const answer = keyedAnswer(raw, String(k));
                if (answer == null) answers[group.at[k]] = alone(item);
                else if (echoes(item.text, answer)) {
                    const other = group.assumed ? await redetectSource(item.text, targetLangCode, code) : null;
                    answers[group.at[k]] = other ? alone(item) : UNTRANSLATABLE;
                } else {
                    recordTranslationSuccess(targetLangCode);
                    answers[group.at[k]] = answer;
                }
            }
        } catch (err) {
            if (!isTranslationQueueActive() || getTranslationBackgroundGeneration() !== generation) {
                for (const i of group.at) answers[i] = DROPPED;
                continue;
            }
            logger.warn('[TranslationService] Batch translation failed', {
                targetLangCode,
                texts: members.length,
                error: err instanceof Error ? err.message : String(err),
            });
            if (err instanceof TranslationTimeoutError) {
                timedOut = true;
                for (const item of members) attemptsFor(item.text, targetLangCode, item.source).noBatch = true;
                for (const i of group.at) answers[i] = null;
            } else {
                for (const [k, item] of members.entries()) answers[group.at[k]] = alone(item);
            }
        }
    }
    return answers;
}

/**
 * Translate a single text string. Returns null on failure — AND on a
 * route-change drop, which callers that keep "already tried" state must tell
 * apart (use {@link translateTextDetailed}).
 */
export function translateText(
    text: string,
    targetLangCode: string,
    options: TranslateOptions = {},
): Promise<string | null> {
    return translateTextDetailed(text, targetLangCode, options).then((r) => r.text);
}

/** Translate multiple texts sequentially. Returns array aligned with input. */
export async function translateTexts(
    texts: string[],
    targetLangCode: string,
): Promise<(string | null)[]> {
    const results: (string | null)[] = [];
    for (const text of texts) {
        results.push(await translateText(text, targetLangCode));
    }
    return results;
}

// ---------------------------------------------------------------------------
// Page batches (the in-app browser's on-device page translation)
// ---------------------------------------------------------------------------

/** Consecutive failed native calls for one language pair before the pair is skipped for the session. */
const PAGE_BREAKER_FAILURES = 3;
const PAGE_BATCH_MAX_ITEMS = 40;
const PAGE_BATCH_MAX_CHARS = 4000;

let pageEpoch = 0;
const pageFailures = new Map<string, number>();
const packChecks = new Map<string, Promise<boolean>>();

/** A new page (or a toggle) supersedes every page batch still waiting: those resolve nulls. */
export function bumpPageEpoch(): number {
    pageEpoch += 1;
    packChecks.clear(); // older epochs are never read again: their batches return before the check
    return pageEpoch;
}

export function __resetPageTranslationForTests(): void {
    pageEpoch = 0;
    pageFailures.clear();
    packChecks.clear();
}

/** Asked once per pair per epoch. Never lets the native call download a pack or show Apple's sheet. */
function packInstalled(source: string, target: string, epoch: number): Promise<boolean> {
    const key = `${epoch}|${source}|${target}`;
    let check = packChecks.get(key);
    if (!check) {
        check = langPackStatus(source, target).then((s) => s === 'installed');
        packChecks.set(key, check);
    }
    return check;
}

/**
 * Translate one page batch with the page's REAL source language, in ONE native call through the
 * shared one-slot queue. Resolves null per text (keep the original) when the batch is stale, the
 * pack is not installed, the pair's breaker is open, or the call failed.
 */
export async function translatePageBatch(
    texts: string[],
    source: string,
    target: string,
    opts: { epoch: number; priority?: number; /** ML Kit path: codes are the app's, the models are the store's */ mlkit?: boolean },
): Promise<(string | null)[]> {
    const nulls = texts.map(() => null);
    // The texts come from an untrusted page: bound what can hold the one native slot.
    let kept = 0;
    for (let chars = 0; kept < Math.min(texts.length, PAGE_BATCH_MAX_ITEMS); kept++) {
        chars += texts[kept].length;
        if (chars > PAGE_BATCH_MAX_CHARS && kept > 0) break;
    }
    if (kept < texts.length) {
        const head = await translatePageBatch(texts.slice(0, kept), source, target, opts);
        return [...head, ...texts.slice(kept).map(() => null)];
    }
    const pair = `${source}|${target}`;
    // ML Kit rejects script-suffixed tags (zh-Hans), so the pack check needs the mapped codes too.
    const src = Platform.OS === 'android' ? nativeTargetLangCode(source) : source;
    const tgt = nativeTargetLangCode(target);
    const stale = () => opts.epoch < pageEpoch;
    if (texts.length === 0 || stale() || (pageFailures.get(pair) ?? 0) >= PAGE_BREAKER_FAILURES) return nulls;

    // Epoch-exempt in the queue: a route change must not drop a page batch, only a newer page does.
    const result = await enqueueTranslationTask(
        async (ctx): Promise<(string | null)[]> => {
            if (stale() || (pageFailures.get(pair) ?? 0) >= PAGE_BREAKER_FAILURES) return nulls;
            const generation = getTranslationBackgroundGeneration();
            if (opts.mlkit) {
                const from = mlkitCodeOf(source), to = mlkitCodeOf(target);
                // The models were fetched before the batch was asked for; never download from the slot.
                if (!from || !to || !modelsOnPhone([from, to])) return nulls;
                let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                    const out = await Promise.race([
                        mlkitTranslate(texts, from, to),
                        new Promise<never>((_, rej) => {
                            timer = setTimeout(() => rej(new TranslationTimeoutError(TRANSLATE_CALL_TIMEOUT_MS)), TRANSLATE_CALL_TIMEOUT_MS);
                        }),
                    ]);
                    pageFailures.delete(pair);
                    return texts.map((_, i) => (typeof out?.[i] === 'string' ? out[i] : null));
                } catch (err) {
                    if (isTranslationQueueActive() && getTranslationBackgroundGeneration() === generation) {
                        pageFailures.set(pair, (pageFailures.get(pair) ?? 0) + 1);
                        logger.warn('[TranslationService] Page batch failed', { source, target, error: err instanceof Error ? err.message : String(err) });
                    }
                    return nulls;
                } finally {
                    if (timer) clearTimeout(timer);
                }
            }
            if (!(await packInstalled(src, tgt, opts.epoch))) return nulls;
            const input: Record<string, string> = {};
            texts.forEach((text, i) => {
                input[String(i)] = text;
            });
            try {
                const raw = await callNativeWithTimeout(
                    input,
                    src,
                    target,
                    TRANSLATE_CALL_TIMEOUT_MS,
                    ctx,
                    false,
                );
                pageFailures.delete(pair);
                return texts.map((_, i) => keyedAnswer(raw, String(i)));
            } catch (err) {
                // Away from the app is not the pair's fault.
                if (isTranslationQueueActive() && getTranslationBackgroundGeneration() === generation) {
                    pageFailures.set(pair, (pageFailures.get(pair) ?? 0) + 1);
                    logger.warn('[TranslationService] Page batch failed', {
                        source,
                        target,
                        error: err instanceof Error ? err.message : String(err),
                    });
                }
                return nulls;
            }
        },
        { epoch: null, priority: opts.priority, label: 'page' },
    );
    return isDropped(result) ? nulls : result;
}

/** A model download can take far longer than a translation. */
const PREPARE_CALL_TIMEOUT_MS = 180_000;

/**
 * Apple path only (Traditional Chinese on iOS; ML Kit pages use getModels). Download a page's language pair. The ONLY page-translation path allowed to show Apple's
 * download sheet, so it runs only from the reader's tap on Get. Goes through the same one slot,
 * so it never overlaps a translation call. True once the pair is prepared.
 */
export async function preparePageLanguage(source: string, target: string): Promise<boolean> {
    const src = Platform.OS === 'android' ? nativeTargetLangCode(source) : source;
    const tgt = nativeTargetLangCode(target);
    try {
        const result = await enqueueTranslationTask(
            async (ctx) => {
                if (Platform.OS === 'android') {
                    // shortcut: this download holds the one translation slot for up to 180 s and nothing cancels it when the browser closes, so feed translation waits behind it; give the fetch its own lane or release it on close once measured on a device.
                    // expo-translate-text has no prepare on Android: a translate call is what makes ML Kit fetch the model.
                    await callNativeWithTimeout({ '0': '.' }, src, target, PREPARE_CALL_TIMEOUT_MS, ctx, false);
                    return true;
                }
                return (await onPrepareTranslation({ sourceLangCode: src, targetLangCode: tgt })).status === 'prepared';
            },
            { epoch: null, label: 'prepare' },
        );
        if (isDropped(result) || !result) return false;
        packChecks.clear(); // the next check must see the new pack
        return true;
    } catch (err) {
        logger.warn('[TranslationService] Prepare failed', { source, target, error: err instanceof Error ? err.message : String(err) });
        return false;
    }
}
