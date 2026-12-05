// The languages the one language list offers (LanguageNameList.tsx):
// English and those this phone can translate into (owner rule: a language the
// phone cannot translate into is never offered). Order: every language the
// phone is set to, in the phone's own order, then the rest (English included) by
// number of speakers (SPEAKER_ORDER). Settings passes the language the app is IN as `current`, so
// it is always listed: a reader never finds their own language missing.
// First launch passes null, so its list stays strictly filtered.
import { getLocales } from 'expo-localization';
import { SUPPORTED_LANGUAGES, normalizeCode } from '@/lib/supported-languages';
import { canTranslateIntoLanguage } from '@/lib/translation-service';

// VoiceOver names languages by Apple's codes, which differ from ours for two of them.
const APPLE_CODES: Record<string, string> = { no: 'nb', tl: 'fil' };

// approx. total speakers (L1+L2), Ethnologue-style estimates; order only
export const SPEAKER_ORDER = [
    'en', 'zh-Hans', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur', 'id', 'de', 'ja', 'mr', 'te', 'tr', 'ta', 'vi',
    'tl', 'ko', 'sw', 'fa', 'ms', 'it', 'th', 'gu', 'kn', 'pl', 'uk', 'zh-Hant', 'nl', 'ro', 'af', 'el', 'hu', 'ht',
    'sv', 'cs', 'he', 'ca', 'bg', 'sq', 'da', 'fi', 'sk', 'no', 'be', 'hr', 'ka', 'gl', 'lt', 'eo', 'ga', 'sl', 'lv',
    'mk', 'et', 'cy', 'mt', 'is',
];

/** The phone's languages as app-language codes, in the phone's order, each once. */
export function phoneLanguages(): string[] {
    const codes = getLocales().map((l) => normalizeCode(l.languageTag));
    return [...new Set(codes.filter((c): c is string => c !== null))];
}

export function offeredLanguages(phones: string | readonly string[], current: string | null) {
    const phoneList = typeof phones === 'string' ? [phones] : phones;
    const offered = SUPPORTED_LANGUAGES.filter(
        (l) => l.code === 'en' || l.code === current || canTranslateIntoLanguage(l.code),
    );
    const rank = (code: string) => {
        const i = phoneList.indexOf(code);
        if (i >= 0) return i;
        const s = SPEAKER_ORDER.indexOf(code);
        // A code missing from SPEAKER_ORDER sorts last; the stable sort keeps SUPPORTED_LANGUAGES' English-name order.
        return phoneList.length + (s >= 0 ? s : SPEAKER_ORDER.length);
    };
    return offered
        .map((l) => ({ code: l.code, endonym: l.endonym, accessibilityLanguage: APPLE_CODES[l.code] ?? l.code }))
        .sort((a, b) => rank(a.code) - rank(b.code));
}
