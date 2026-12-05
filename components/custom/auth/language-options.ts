// The languages the one language list offers (LanguageNameList.tsx):
// English and those this phone can translate into (owner rule: a language the
// phone cannot translate into is never offered). Order: every language the
// phone is set to, in the phone's own order, then English, then the rest by
// English name. Settings passes the language the app is IN as `current`, so
// it is always listed: a reader never finds their own language missing.
// First launch passes null, so its list stays strictly filtered.
import { getLocales } from 'expo-localization';
import { SUPPORTED_LANGUAGES, normalizeCode } from '@/lib/supported-languages';
import { canTranslateIntoLanguage } from '@/lib/translation-service';

// VoiceOver names languages by Apple's codes, which differ from ours for two of them.
const APPLE_CODES: Record<string, string> = { no: 'nb', tl: 'fil' };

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
        return i >= 0 ? i : code === 'en' ? phoneList.length : phoneList.length + 1;
    };
    return offered
        .map((l) => ({ code: l.code, endonym: l.endonym, accessibilityLanguage: APPLE_CODES[l.code] ?? l.code }))
        .sort((a, b) => rank(a.code) - rank(b.code));
}
