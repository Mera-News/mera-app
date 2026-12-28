// NOTE(app-rethink wave): the `card` variant is SUPERSEDED by
// components/custom/cards/ (ArticleCardBase + ArticleSuggestionCard). Nothing
// renders this component with variant="card" anymore. The `screen` variant is
// STILL LIVE — the article/suggestion detail screens use it — so leave the CARD
// path alone; new card work goes in components/custom/cards/.
//
// The screen path's rationale block is: priority chip on the LEFT, rationale
// text right-aligned and non-italic. A Mera glyph briefly lived in this block as
// the Ask-Mera affordance; it was removed again — the action row's Mera button
// (ArticleFeedbackPrompt / CardActionBar) is the single entry point.
import { ArticleMetaRow } from '@/components/custom/ArticleMetaRow';
import { placeOf } from '@/components/custom/article-meta-strings';
import { openPublicationPage } from '@/components/custom/publication-page/open-publication-page';
import ExtractedMetadataPanel from '@/components/custom/news-detail/ExtractedMetadataPanel';
import {
    DETAIL_BACK_SIZE,
    DETAIL_BACK_TOP_OFFSET,
} from '@/components/custom/news-detail/detail-top-bar-metrics';
import SmoothScrollView, { SmoothScrollViewRef } from '@/components/custom/SmoothScrollView';
import TranslatableDynamic, { type TranslatableDisplayState } from '@/components/custom/TranslatableDynamic';
import { Box } from '@/components/ui/box';
import { Card } from '@/components/ui/card';
import { Image } from '@/components/ui/image';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { HERO_TARGET_PX } from '@/lib/images/upgrade-image-url';
import { useUpgradedImageSource } from '@/lib/images/use-upgraded-image-source';
import { useBlurImagesStore } from '@/lib/stores/blur-images-store';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useIsReasonBeingWritten, useIsRowReading } from '@/lib/stores/selectors';
import { useColors } from '@/lib/theme/tokens';
import { useShownHeadline } from '@/lib/headline-titles/use-shown-headline';
import ReasonNote, { notePendingMode } from '@/components/custom/cards/ReasonNote';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { showsBelowGate, showsChipOnly } from '@/components/custom/cards/note-pending-mode';
import { isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { noteHeldLineKey, notReadLineKey } from '@/components/custom/cards/not-read-line';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

type ArticleSuggestionContainerVariant = 'card' | 'screen';

interface BaseProps {
    variant: ArticleSuggestionContainerVariant;
    // card-only
    timestamp?: string;
    isNew?: boolean;
    onPress?: () => void;
    // screen-only
    scrollViewRef?: React.Ref<SmoothScrollViewRef>;
    onScrollPositionChange?: (y: number) => void;
    /** Fires once when the user scrolls near the bottom (re-arms after scrolling
     *  back up) — forwarded to SmoothScrollView's `onEndReached`. Used to grow
     *  lazily-rendered footer content (e.g. the related-articles list). */
    onEndReached?: () => void;
    contentTopInset?: number;
    contentBottomInset?: number;
    footer?: React.ReactNode;
    // Screen-variant only — slot rendered between the title and the
    // reason box (or in its place when there's no reason, e.g. the
    // article-detail path).
    aboveReason?: React.ReactNode;
    /** Marks the article/suggestion as already-read — shows the meta row's
     *  NEW badge in the meta row. It draws no indicator of its own — the eye glyph
   *  it used to show was deliberately removed. Screen-variant only (detail
     *  screens); the card variant has no live consumers. Default false. */
    read?: boolean;
    /** Forwarded to the TITLE's TranslatableDynamic (the toggle-enabled screen
     *  instance) — fires whenever the displayed title variant changes so the
     *  detail screen can share whichever title the reader currently sees. */
    onTitleDisplayChange?: (state: TranslatableDisplayState) => void;
}

type SuggestionProps = BaseProps & { suggestion: ForYouSuggestion; article?: never };
type ArticleProps = BaseProps & { article: NewsArticle; suggestion?: never };

type ArticleSuggestionContainerProps = SuggestionProps | ArticleProps;

const SCREEN_HEADER_HEIGHT = 240;

// Geometry of the detail screens' floating top row (DetailTopBar): 44pt circles
// at `top: insets.top + 8`. With a hero image the parallax
// header sits under the button and the meta row clears it naturally; with NO
// image the meta row would otherwise start right under the button and collide
// with it. Push the content down by the button's own footprint + a comfortable
// gap, derived from these values rather than a magic number.
const BACK_BUTTON_TOP_OFFSET = DETAIL_BACK_TOP_OFFSET;
const BACK_BUTTON_SIZE = DETAIL_BACK_SIZE;
const NO_IMAGE_BREATHING_ROOM = 16;

const NO_IMAGE_META_CLEARANCE =
    BACK_BUTTON_TOP_OFFSET + BACK_BUTTON_SIZE + NO_IMAGE_BREATHING_ROOM; // 68

const ArticleSuggestionContainerImpl: React.FC<ArticleSuggestionContainerProps> = (props) => {
    const {
        variant,
        timestamp,
        isNew = false,
        onPress,
        scrollViewRef,
        onScrollPositionChange,
        onEndReached,
        contentTopInset = 0,
        contentBottomInset = 0,
        footer,
        aboveReason,
        read = false,
        onTitleDisplayChange,
    } = props;

    const suggestion = 'suggestion' in props ? props.suggestion : undefined;
    const article = 'article' in props ? props.article : undefined;
    const isSuggestion = !!suggestion;

    const { t } = useTranslation();

    // Common view model derived from whichever source was provided.
    const imageUrl = suggestion?.image_url ?? article?.image_url ?? null;
    // English source used as the base for on-device translation.
    const titleEnglish = suggestion?.title_en
        ?? article?.title_en_internal_only
        ?? article?.title
        ?? null;
    // Original-language version shown directly when appLanguage matches the article language.
    const titleOriginal: string | undefined = suggestion
        ? (suggestion.title_original ?? undefined)
        : (article?.title ?? undefined);
    const sourceLanguage = (suggestion?.language_code ?? article?.original_language_code) ?? undefined;
    // The server's title as it was when the page opened: nothing changes while reading.
    const serverTitle = useShownHeadline(suggestion?.articleId ?? article?._id, 'hold').title;
    const appLanguage = useAppLanguage();
    const metaPubDate = timestamp
        ?? suggestion?.firstPubDate
        ?? suggestion?.createdAt
        ?? article?.pubDate
        ?? '';
    const metaLanguageCode = suggestion?.language_code ?? article?.original_language_code ?? null;
    const metaPublicationName = suggestion?.publication_name
        ?? article?.publicationSource?.publication_name
        ?? null;
    const metaCountryCode = suggestion?.country_code
        ?? article?.publicationSource?.country_code
        ?? null;
    // The detail screen's "Name ⓘ": opens the publication page, by publisher
    // id when the article carries one, else by the raw name plus country.
    // Never a feed id. The card variant has no live consumers.
    const metaPublisherId = article?.publicationSource?.newsPublisherId ?? null;
    const openPublication = variant === 'screen' && (metaPublicationName || metaPublisherId)
        ? () =>
            openPublicationPage({
                publisherId: metaPublisherId,
                rawName: metaPublicationName,
                countryCode: metaCountryCode,
            })
        : undefined;

    // Extraction metadata for the transparency panel (screen variant only,
    // see ExtractedMetadataPanel) and the meta row's place. All three come from
    // a local suggestion row (the mapper projects `geo_tags_json` onto
    // `ForYouSuggestion.geoTags`) or else the live article. An empty row list
    // falls through: rows read as `[]` when the column is empty.
    const metaEventType = suggestion?.eventType ?? article?.event_type ?? null;
    const metaEntities = suggestion?.entities ?? article?.entities ?? null;
    const metaGeoTags = suggestion?.geoTags?.length ? suggestion.geoTags : article?.geo_tags ?? null;

    // While Show original is up, the meta row names the publication the same way.
    const [originalUp, setOriginalUp] = useState(false);
    const handleTitleDisplay = useCallback(
        (s: TranslatableDisplayState) => {
            setOriginalUp(s.toggledToOriginal);
            onTitleDisplayChange?.(s);
        },
        [onTitleDisplayChange],
    );
    const blurImages = useBlurImagesStore((s) => s.blurImages);
    // The Feed card's image machine (rewritten -> original -> fail), so the
    // detail hero shows the same rendition the card did. Skipped under blur.
    const heroImage = useUpgradedImageSource(imageUrl, HERO_TARGET_PX, { enabled: !blurImages });
    const showImage = !!imageUrl && !heroImage.failed;

    // Relevance/reason only apply to the suggestion path. Driven by the
    // article-suggestion status state machine.
    const status = suggestion?.status;
    const relevanceReady = !!status && status !== ArticleSuggestionStatus.Unscored;
    const relevance = suggestion?.relevance ?? 0;
    const reason = relevanceReady ? suggestion?.reason ?? '' : '';
    // The detail screen reads the hold itself (one subscription per screen),
    // the same input and rule (`notePendingMode`) as the Feed card.
    const readHeld = useReadHeld();
    const pendingMode = suggestion ? notePendingMode(suggestion, readHeld.held) : undefined;
    // A row with no note (Skip notes): the chip alone, the same rule as the Feed card.
    const chipOnly = suggestion
        ? showsChipOnly(suggestion) || (status === ArticleSuggestionStatus.ReasonSkipped && !(suggestion.reason ?? ''))
        : false;
    // Mera read it and scored it below its bar: no note is owed (the card's rule).
    const belowGate = suggestion ? showsBelowGate(suggestion) : false;
    const colors = useColors();
    const rowReading = useIsRowReading(suggestion?._id ?? '');
    const writingNow = useIsReasonBeingWritten(suggestion?._id ?? '');

    const isCard = variant === 'card';
    const displayTitle = titleEnglish || t('feed.newsCluster');

    const metaRow = (
        <Box>
            <ArticleMetaRow
                pubDate={metaPubDate}
                languageCode={metaLanguageCode}
                publicationName={metaPublicationName}
                originalName={originalUp}
                countryCode={metaCountryCode}
                variant={variant}
                isNew={isNew}
                read={read}
                onPublicationPress={openPublication}
                place={placeOf(metaGeoTags)}
            />
            {isCard && __DEV__ && relevanceReady ? (
                <Box className="self-end mt-1 px-2 py-0.5 rounded bg-background-50">
                    <Text size="xs" className="text-typography-400 font-mono">
                        {relevance.toFixed(2)}
                    </Text>
                </Box>
            ) : null}
        </Box>
    );

    const titleEl = (
        <TranslatableDynamic
            as="heading"
            text={serverTitle ?? displayTitle}
            textLanguage={serverTitle ? appLanguage : undefined}
            originalText={titleOriginal}
            originalLanguage={sourceLanguage}
            size={isCard ? 'lg' : '2xl'}
            className={isCard ? '' : 'text-ink'}
            style={isCard ? undefined : { paddingTop: 8 }}
            // No translated glyph: the Show original chip under the title already says it.
            showToggle={!isCard}
            onDisplayChange={handleTitleDisplay}
        />
    );

    const reasonBoxEl = isSuggestion && relevanceReady && (reason || pendingMode || chipOnly || belowGate) ? (
        <ReasonNote
            relevance={relevance}
            reason={reason}
            pendingMode={pendingMode}
            heldLine={
                pendingMode === 'held'
                    ? t(noteHeldLineKey({ resetAt: readHeld.resetAt }), { time: limitUnlockTime(readHeld.resetAt) })
                    : undefined
            }
            writingNow={writingNow}
            topicIds={suggestion?.userTopicIds}
            testID="detail-reason"
            belowGate={belowGate}
            showTranslatedGlyph={!isCard}
        />
    ) : isSuggestion && suggestion && isNotRead(suggestion) ? (
        // Said instead of the not-read line while Mera reads this very story.
        rowReading ? (
            <View testID="detail-not-read" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <StateGlyph kind="sheet" size={16} color={colors.ink3} moving />
                <Text size="sm" className="text-ink-3">{t('onboarding.v2.news.reading')}</Text>
            </View>
        ) : (
            <Text size="sm" className="text-ink-3" testID="detail-not-read">
                {t(notReadLineKey(readHeld), { time: limitUnlockTime(readHeld.resetAt) })}
            </Text>
        )
    ) : null;

    if (isCard) {
        return (
            <Pressable onPress={onPress}>
                <Card variant="elevated" size="md" className="mb-4 overflow-hidden">
                    {showImage && (
                        <Box className="w-full h-48 overflow-hidden rounded-t-lg">
                            <Image
                                source={{ uri: heroImage.uri! }}
                                alt={displayTitle}
                                className="w-full h-full"
                                resizeMode="cover"
                                recyclingKey={suggestion?._id ?? article?._id}
                                blurRadius={blurImages ? 24 : undefined}
                                onError={heroImage.onError}
                            />
                        </Box>
                    )}
                    <VStack className="p-4" space="sm">
                        {metaRow}
                        {titleEl}
                        {reasonBoxEl}
                    </VStack>
                </Card>
            </Pressable>
        );
    }

    return (
        <SmoothScrollView
            ref={scrollViewRef}
            style={{ flex: 1 }}
            // M7: a hero starts at the very top, under the status-bar scrim;
            // the inset only pads a screen with no hero.
            contentContainerStyle={{ paddingTop: showImage ? 0 : contentTopInset }}
            headerHeight={SCREEN_HEADER_HEIGHT}
            onScrollPositionChange={onScrollPositionChange}
            onEndReached={onEndReached}
            parallaxHeader={
                showImage ? (
                    <Box className="w-full h-full">
                        <Image
                            source={{ uri: heroImage.uri! }}
                            alt={displayTitle}
                            className="w-full h-full"
                            resizeMode="cover"
                            // N14: "Blur images" covers the detail hero too, not
                            // only the cards that led here.
                            blurRadius={blurImages ? 24 : undefined}
                            testID="detail-hero-image"
                            onError={heroImage.onError}
                        />
                    </Box>
                ) : undefined
            }
        >
            <VStack className="p-5" space="lg">
                {/* With an image the meta row follows the hero at the VStack's
                    own padding (M7: an extra `mt-10` left ~60pt of dead space);
                    with no image, it clears the floating back button instead.

                    NO BACKGROUND, deliberately. This row used to carry its own
                    `bg-background-50` fill, then a glass plate, to occlude the
                    parallax hero: SmoothScrollView uses Reanimated's default
                    EXTEND extrapolation on translateY, so while scrolling there
                    is a window where the header's semi-transparent image sits
                    right behind this row. Both treatments read as a band pasted
                    across the page, so the fill is gone entirely and the row sits directly on the page like
                    the no-image branch below. The parallax overlap is accepted:
                    it is brief, partial, and less objectionable than a permanent
                    slab. Reworking the parallax math is the real fix if it ever
                    becomes a problem — SmoothScrollView is shared, so that is
                    not a change to make casually. */}
                {showImage ? (
                    <Box testID="detail-meta">{metaRow}</Box>
                ) : (
                    <Box style={{ marginTop: NO_IMAGE_META_CLEARANCE }}>{metaRow}</Box>
                )}
                {titleEl}
                {aboveReason}
                {reasonBoxEl}
                <ExtractedMetadataPanel
                    eventType={metaEventType}
                    entities={metaEntities}
                    geoTags={metaGeoTags}
                />
                {footer}
                <Box style={{ height: contentBottomInset }} />
            </VStack>
        </SmoothScrollView>
    );
};

// Memoized (default shallow compare) so a row bails out of re-rendering when its
// props are referentially unchanged. The feed sync's identity-preserving merge
// keeps the same `suggestion` object reference for untouched rows, so shallow
// compare short-circuits the whole card subtree on unrelated store ticks (A2).
export const ArticleSuggestionContainer = React.memo(ArticleSuggestionContainerImpl);

export default ArticleSuggestionContainer;
