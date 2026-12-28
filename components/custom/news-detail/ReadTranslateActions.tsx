import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import { pageNeedsTranslation } from '@/lib/browser/open-site';
import { WEBSITE_URL } from '@/lib/config/branding';
import { usePublicationReadingCriteria, type PublicationProfileKey } from '@/lib/publication-profile-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useEffectiveTranslationMode } from '@/lib/browser/effective-mode';
import { warmPageTranslation } from '@/lib/browser/translator';
import { useColors } from '@/lib/theme/tokens';
import { buildGoogleTranslateUrl, getArticleTranslationSupport } from '@/lib/translation-service';
import { appendReferrer, openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo } from 'react';
import type { ArticleMenuItem } from '@/components/custom/cards/ArticleOverflowMenu';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useShownPublication } from '@/lib/stores/publication-display-store';
import { publisherRouteInk } from '@/components/custom/news-detail/read-route-ink';

/** The read route spans the text column: a 40pt outline pill inside a 44pt touch frame pulled back by
 *  negative margins, so the layout sees 40 (never hitSlop). */
const PILL_HEIGHT = 40;
const TOUCH_TARGET = 44;
const FRAME_BLEED = (TOUCH_TARGET - PILL_HEIGHT) / 2;
const ICON_SIZE = 18;
/** The translation warning shows under this reading-check translation score. It catches notranslate (40), a
 *  failed translator (60) and text as images (70), not a missing lang attribute (85) or blocked selection (80). */
const TRANSLATION_WARN_BELOW = 75;
/** The warning's text line; its touch frame grows to 44pt by padding given back by negative margins. Up only
 *  to the read pill's frame (the block's 10pt gap less its bleed), the rest down. */
const WARNING_LINE = 20;
const BLOCK_GAP = 10;
const WARNING_BLEED_UP = BLOCK_GAP - FRAME_BLEED;
const WARNING_BLEED_DOWN = TOUCH_TARGET - WARNING_LINE - WARNING_BLEED_UP;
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

/** A language the phone cannot translate, read while pages translate on the phone (device mode, chosen or forced by
 *  "On this phone" processing): only then does Google Translate get its own pill (owner). In hybrid the browser
 *  sends every language to Private cloud. */
function useArticleTranslationStatus(sourceLanguage: string | null | undefined, appLanguage: string) {
    const hybrid = useEffectiveTranslationMode() === 'hybrid';
    const status = getArticleTranslationSupport(sourceLanguage, appLanguage).status;
    return hybrid && status === 'not-translatable' ? 'translatable' : status;
}

/** The referrer goes on the article itself: Google carries the wrapped `u` through. */
function openOnGoogleTranslate(articleUrl: string, appLanguage: string): void {
    void openInAppBrowser(buildGoogleTranslateUrl(appendReferrer(articleUrl), appLanguage)).catch(() => undefined); // no browser, or a second tap while one is open
}

/**
 * "Read on Google Translate" for the detail screens' ••• menu (owner): offered whenever the article is in
 * another language than the app's, for a reader who wants Google's version. Not offered when the read block
 * already shows it as a pill (this phone cannot translate the article's language).
 */
export function useGoogleTranslateMenuItem(articleUrl: string | null, sourceLanguage: string | null | undefined): ArticleMenuItem | null {
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const status = useArticleTranslationStatus(sourceLanguage, appLanguage);
    return useMemo(() => {
        if (!articleUrl || !pageNeedsTranslation(sourceLanguage)) return null;
        if (status === 'not-translatable') return null;
        return {
            key: 'google-translate',
            label: t('articleDetail.readOnGoogleTranslate'),
            a11yLabel: t('articleDetail.readOnGoogleTranslateA11y'),
            icon: 'g-translate',
            testID: 'menu-google-translate',
            run: () => openOnGoogleTranslate(articleUrl, appLanguage),
        };
    }, [articleUrl, sourceLanguage, appLanguage, status, t]);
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
    /** The original title is up: name the publication as it names itself. */
    originalName?: boolean;
    /** The screen's own "open article" handler (records the publication visit,
     *  opens the in-app browser, etc.) — called with `articleUrl` for the
     *  primary read button. */
    onOpenUrl: (url: string) => void;
    /** The publication, for the reading check's translation score: the publisher id when the
     *  screen has it, else the raw name and country. */
    publicationKey?: PublicationProfileKey | null;
}

/**
 * The read block for the article detail screens (`ArticleSuggestionScreen`,
 * `ArticleDetailScreen`): a "Read on <publication>" pill. The screen's
 * `onOpenUrl` opens the in-app browser, which translates the page on the phone
 * when the article is in another language. The pill is green when the reader
 * can read it (same language, or this phone translates it), else the ink outline.
 * When this phone cannot translate the article's language and pages translate on the phone (owner), a green
 * "Read on Google Translate" pill sits above it, opened in the system browser
 * view so Google's page never enters a site's container. Under them, a line
 * warns when the reading check found the site translates badly and the article
 * needs translating; it opens the publication's report.
 *
 * The visual is hidden under a childless labelled button (an icon glyph inside a
 * button surfaces on iOS as its own StaticText).
 */
const ReadTranslateActions: React.FC<ReadTranslateActionsProps> = ({
    articleUrl,
    sourceLanguage,
    publicationName,
    originalName = false,
    onOpenUrl,
    publicationKey,
}) => {
    const { t } = useTranslation();
    const colors = useColors();
    const appLanguage = useAppLanguage();

    const support = { status: useArticleTranslationStatus(sourceLanguage, appLanguage) };
    // Display only: the publication in the app language when known. The
    // visit `onOpenUrl` records is keyed by the screen's raw name, not this.
    const publicationShown = useShownPublication(publicationName?.trim() ?? '', originalName);
    const publication = publicationShown ? titleCasePublication(publicationShown) : null;
    // Only an article in a known language other than the app's can warn, so only it asks Mera's server.
    const needsTranslation = support.status !== 'unknown' && pageNeedsTranslation(sourceLanguage);
    const reading = usePublicationReadingCriteria(needsTranslation ? publicationKey : null);
    const translationScore = reading.answer?.criteria?.translation;
    const warnId =
        translationScore != null && translationScore < TRANSLATION_WARN_BELOW ? reading.answer?.newsPublisherId : null;
    const warning = t('articleDetail.translationWarning');
    // Private cloud translates this article if the reader opens it: get its model's key ready now (owner).
    const hybrid = useEffectiveTranslationMode() === 'hybrid';
    const foreign = !!sourceLanguage && pageNeedsTranslation(sourceLanguage);
    useEffect(() => {
        if (hybrid && foreign) warmPageTranslation();
    }, [hybrid, foreign]);

    // The warning's frame; without a publisher id it is the blank reserve (no link).
    const warningFrame = (publisherId: string | null) => (
        <View
            testID={publisherId ? 'detail-translation-warning-frame' : undefined}
            style={{
                minHeight: TOUCH_TARGET,
                paddingTop: WARNING_BLEED_UP,
                marginTop: -WARNING_BLEED_UP,
                paddingBottom: WARNING_BLEED_DOWN,
                marginBottom: -WARNING_BLEED_DOWN,
            }}
        >
            <View {...HIDDEN} pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ height: WARNING_LINE, justifyContent: 'center' }}>
                    <MaterialIcons name="warning-amber" size={16} color={colors.warning} {...HIDDEN} />
                </View>
                <Text style={{ flex: 1, color: colors.ink2, fontSize: 14, lineHeight: WARNING_LINE }}>{warning}</Text>
            </View>
            {publisherId ? (
                <Pressable
                    testID="detail-translation-warning"
                    accessibilityRole="link"
                    accessibilityLabel={warning}
                    accessibilityHint={t('publicationPage.readingScoreHint')}
                    // The publication's reading check report, as the publication page's score line opens it.
                    onPress={() =>
                        void openInAppBrowser(withAppLanguage(`${WEBSITE_URL}/publications/${publisherId}`)).catch(
                            () => undefined, // no browser, or a second tap while one is open
                        )
                    }
                    style={StyleSheet.absoluteFill}
                />
            ) : null}
        </View>
    );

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
        <View style={{ gap: BLOCK_GAP, marginTop: 13 }} testID="detail-read-routes">
            {support.status === 'not-translatable'
                ? route(
                      'detail-read-google-translate',
                      'g-translate',
                      t('articleDetail.readOnGoogleTranslate'),
                      () => openOnGoogleTranslate(articleUrl, appLanguage),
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
            {warnId ? (
                <Appear>{warningFrame(warnId)}</Appear>
            ) : needsTranslation && reading.mayAnswer ? (
                // The line's space is held, invisible, while the answer may come and after it says no warning
                // (as PublicationHeader holds its score line): the blocks below the read block never move.
                <View testID="detail-translation-warning-reserve" {...HIDDEN} pointerEvents="none" style={{ opacity: 0 }}>
                    {warningFrame(null)}
                </View>
            ) : null}
        </View>
    );
};

export default ReadTranslateActions;
