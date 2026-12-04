import { Text } from '@/components/ui/text';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { buildGoogleTranslateUrl, getArticleTranslationSupport } from '@/lib/translation-service';
import { appendReferrer, openInAppBrowser } from '@/lib/web-browser-utils';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { publisherRouteInk } from '@/components/custom/news-detail/read-route-ink';

/** The read route spans the text column: a 40pt outline pill inside a 44pt touch frame pulled back by
 *  negative margins, so the layout sees 40 (never hitSlop). */
const PILL_HEIGHT = 40;
const TOUCH_TARGET = 44;
const FRAME_BLEED = (TOUCH_TARGET - PILL_HEIGHT) / 2;
const ICON_SIZE = 18;
const HIDDEN = {
    accessible: false,
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
} as const;

/**
 * Title-case a publisher name WITHOUT destroying acronyms: only words that are
 * entirely lowercase get capitalised, so "the hindu" → "The Hindu" while
 * "BBC News" and "ABC.net.au" are left exactly as published. Words in
 * caseless scripts (Devanagari, Arabic, CJK) pass through untouched because
 * `toUpperCase()` is the identity there.
 */
function titleCasePublication(name: string): string {
    return name
        .trim()
        .split(' ')
        .map((word) =>
            /[A-Z]/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1),
        )
        .join(' ');
}

interface ReadTranslateActionsProps {
    /** The publisher's article URL. */
    articleUrl: string;
    /** Article's detected source language code. Drives the pill's ink
     *  ({@link getArticleTranslationSupport}). */
    sourceLanguage?: string | null;
    /** Publisher name: the original button's label, spoken as "Read on
     *  {{publication}}". When absent/blank it falls back to "Read Article". */
    publicationName?: string | null;
    /** The screen's own "open article" handler (records the publication visit,
     *  opens the in-app browser, etc.) — called with `articleUrl` for the
     *  primary read button. */
    onOpenUrl: (url: string) => void;
}

/**
 * The read block for the article detail screens (`ArticleSuggestionScreen`,
 * `ArticleDetailScreen`): a "Read on <publication>" pill. The screen's
 * `onOpenUrl` opens the in-app browser, which translates the page on the phone
 * when the article is in another language. The pill is green when the reader
 * can read it (same language, or this phone translates it), else the ink outline.
 * When this phone cannot translate the article's language (owner), a green
 * "Read on Google Translate" pill sits above it, opened in the system browser
 * view so Google's page never enters a site's container.
 *
 * The visual is hidden under a childless labelled button (an icon glyph inside a
 * button surfaces on iOS as its own StaticText).
 */
const ReadTranslateActions: React.FC<ReadTranslateActionsProps> = ({
    articleUrl,
    sourceLanguage,
    publicationName,
    onOpenUrl,
}) => {
    const { t } = useTranslation();
    const colors = useColors();
    const appLanguage = useAppLanguage();

    const support = getArticleTranslationSupport(sourceLanguage, appLanguage);
    // Display only: the publication in the app language when known. The
    // visit `onOpenUrl` records is keyed by the screen's raw name, not this.
    const publicationShown = useDisplayPublication(publicationName?.trim() ?? '');
    const publication = publicationShown ? titleCasePublication(publicationShown) : null;

    const route = (
        testID: string,
        icon: keyof typeof MaterialIcons.glyphMap,
        label: string,
        onPress: () => void,
        ink: string,
        a11yLabel: string = label,
    ) => (
        <View testID={`${testID}-frame`} style={{ height: TOUCH_TARGET, marginVertical: -FRAME_BLEED, justifyContent: 'center' }}>
            <View
                testID={`${testID}-pill`}
                pointerEvents="none"
                {...HIDDEN}
                style={{
                    height: PILL_HEIGHT,
                    borderRadius: PILL_HEIGHT / 2,
                    borderWidth: 1,
                    borderColor: ink,
                    paddingHorizontal: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                }}
            >
                <MaterialIcons name={icon} size={ICON_SIZE} color={ink} {...HIDDEN} />
                <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    scaleTier="chrome"
                    style={{ flexShrink: 1, color: ink, fontSize: 15, lineHeight: 20, fontWeight: '600' }}
                >
                    {label}
                </Text>
            </View>
            <Pressable
                testID={testID}
                accessibilityRole="button"
                accessibilityLabel={a11yLabel}
                onPress={onPress}
                style={StyleSheet.absoluteFill}
            />
        </View>
    );

    return (
        // 13pt here + the screen VStack's ~11pt gap: about 24pt under the
        // action row, as in the old build.
        <View style={{ gap: 10, marginTop: 13 }} testID="detail-read-routes">
            {support.status === 'not-translatable'
                ? route(
                      'detail-read-google-translate',
                      'g-translate',
                      t('articleDetail.readOnGoogleTranslate'),
                      // The referrer goes on the article itself: Google carries the wrapped `u` through.
                      () => void openInAppBrowser(buildGoogleTranslateUrl(appendReferrer(articleUrl), appLanguage)).catch(() => undefined), // no browser, or a second tap while one is open
                      colors.positive,
                      t('articleDetail.readOnGoogleTranslateA11y'),
                  )
                : null}
            {route(
                'detail-read-publisher',
                'open-in-new',
                publication ? t('articleDetail.readOn', { publication }) : t('articleDetail.readArticle'),
                () => onOpenUrl(articleUrl),
                publisherRouteInk(support.status) === 'positive' ? colors.positive : colors.ink,
            )}
        </View>
    );
};

export default ReadTranslateActions;
