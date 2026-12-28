// The meta row's three spoken strings (publication, age, language), in ONE
// place: ArticleMetaRow draws them, and the card roots read them in their
// explicit accessibility label, so the two can never say different things.

import { getLocalizedLanguageName } from '@/lib/algorithms/language-names';
import { useTimeTickValue } from '@/lib/time-tick';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import { useTranslation } from 'react-i18next';
import { usePublicationName } from '@/components/custom/original-view/OriginalView';

export interface ArticleMetaStrings {
    /** The publication as the reader should SEE it: its display name in the
     *  app language (lib/stores/publication-display-store), else the stored
     *  name. Display only, never a key. '' when absent. */
    publication: string;
    /** The relative age, on the shared 60s clock. */
    age: string;
    /** The article's language, named in the reader's language. '' when unknown. */
    language: string;
}

export function useArticleMetaStrings(
    pubDate: string | null | undefined,
    languageCode: string | null | undefined,
    publicationName: string | null | undefined,
    originalName = false,
): ArticleMetaStrings {
    const { t, i18n } = useTranslation();
    // The app language from i18n, which the language store keeps in step.
    // NOT the store hook: it pulls the settings service (and the database)
    // into every card's import graph, and a card suite dies on initializeJSI.
    const appLanguage = i18n?.language ?? 'en';
    // The shared 60s clock (lib/time-tick.ts): `formatTimeAgo` is pure, so the
    // age is only as fresh as the render that produced it. Subscribing to the
    // LABEL rather than the raw clock keeps every consumer (the row, the card's
    // label) ticking together while re-rendering only when the string changes.
    const emptyLabel = t('feed.justNow');
    const age = useTimeTickValue((now) =>
        formatTimeAgo(t, pubDate ?? '', { now, emptyLabel, absoluteAfterDays: 7, locale: appLanguage }),
    );
    const publication = usePublicationName((publicationName ?? '').trim(), originalName);
    return {
        publication,
        age,
        language: getLocalizedLanguageName(languageCode, appLanguage) ?? '',
    };
}

/** An explicit spoken label from its parts, in order, the way VoiceOver joins
 *  a container's children: ", " between the non-empty ones. */
export function composeSpokenLabel(parts: readonly (string | null | undefined | false)[]): string {
    return parts
        .map((p) => (typeof p === 'string' ? p.trim() : ''))
        .filter((p) => p.length > 0)
        .join(', ');
}

const titleCase = (s: string) =>
    s.replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase());

/** The place a card shows beside its flag: the first tag's city, else its
 *  region, trimmed and in title case (stored names are lowercase, "new delhi");
 *  null when no tag names either. Takes both the GraphQL and the suggestion shape. */
export function placeOf(
    tags: readonly { city?: string | null; region?: string | null }[] | null | undefined,
): string | null {
    for (const tag of tags ?? []) {
        const city = tag.city?.trim();
        if (city) return titleCase(city);
        const region = tag.region?.trim();
        if (region) return titleCase(region);
    }
    return null;
}
