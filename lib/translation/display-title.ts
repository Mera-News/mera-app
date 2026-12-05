import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';

const base = (code: string): string => primarySubtag(canonicalizeLanguageCode(code) ?? code);

/** Languages the reader knows: the app language and English. shortcut: no "languages I read" setting exists yet; add it here when one does. */
export function isKnownLanguage(code: string | null | undefined, appLanguage: string): boolean {
    if (!code) return false;
    const b = base(code);
    return b === 'en' || b === base(appLanguage);
}

export interface DisplayTitle {
    readonly text: string;
    /** Set only when the original is shown: TranslatableDynamic then reads its language. */
    readonly originalText?: string;
    readonly originalLanguage?: string;
    /** 'en' when the English title stands in; never a language the reader lacks. */
    readonly textLanguage?: string;
}

/**
 * The one title rule outside the browser: the original when its language is one the reader knows,
 * else the English title (translated English to the app language downstream), else nothing to show.
 * An original with no language code cannot be proven foreign, so it counts as known.
 */
export function pickDisplayTitle(o: {
    titleEnglish?: string | null;
    titleOriginal?: string | null;
    originalLanguage?: string | null;
    appLanguage: string;
}): DisplayTitle | null {
    const original = o.titleOriginal || undefined;
    if (original && (!o.originalLanguage || isKnownLanguage(o.originalLanguage, o.appLanguage))) {
        return { text: original, originalText: original, originalLanguage: o.originalLanguage ?? undefined };
    }
    if (o.titleEnglish) return { text: o.titleEnglish, textLanguage: 'en' };
    return null;
}
