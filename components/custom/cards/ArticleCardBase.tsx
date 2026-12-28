import { HERO_IMAGE_CLASS } from '@/lib/layout/card-metrics';
import { SIMILAR_ARTICLES_LINE_ENABLED } from '@/lib/config/feature-gates';
import { ArticleMetaRow } from '@/components/custom/ArticleMetaRow';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Appear } from '@/components/ui/appear';
import ImprovingTranslationIcon from '@/components/custom/ImprovingTranslationIcon';
import { useShownHeadline, useTitleGlyph } from '@/lib/headline-titles/use-shown-headline';
import { Box } from '@/components/ui/box';
import { Card } from '@/components/ui/card';
import { Heading } from '@/components/ui/heading';
import { Text } from '@/components/ui/text';
import { Image } from '@/components/ui/image';
import PressableCard from '@/components/custom/cards/PressableCard';
import FlatCardSurface from '@/components/custom/cards/FlatCardSurface';
import { composeSpokenLabel, useArticleMetaStrings } from '@/components/custom/article-meta-strings';
import { VStack } from '@/components/ui/vstack';
import { pickDisplayTitle } from '@/lib/translation/display-title';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useBlurImagesStore } from '@/lib/stores/blur-images-store';
import { View, type AccessibilityActionEvent, type ViewInstance } from 'react-native';
import { Link, type Href } from 'expo-router';
import React from 'react';
import { useUpgradedImageSource } from '@/lib/images/use-upgraded-image-source';
import { HERO_TARGET_PX } from '@/lib/images/upgrade-image-url';
import { recordHeroLoad } from '@/lib/images/image-resolution-stats';
import { useTranslation } from 'react-i18next';
import SimilarArticlesRow from '@/components/custom/cards/SimilarArticlesRow';
import { useCardTaps } from '@/components/custom/setup/setup-notice';

/**
 * ArticleCardBase — the full-size feed card CHROME, extracted verbatim from
 * `ArticleSuggestionContainer`'s `isCard` branch. Purely presentational and
 * decoupled from any data model: callers pass a flat view-model plus two slots.
 *
 * Layout:
 *   Pressable → elevated Card → hero (192px, ONLY when there is a real image
 *   that loaded) → VStack{ meta row, title, children }.
 *
 * An article with no image renders no image region at all: the card starts at
 * the meta row. It used to get a shortened 112px band carrying a dimmed Mera
 * watermark, which read as a broken photo rather than a deliberate marker. The
 * surrounding padding needs no adjustment for that case and none is applied —
 * the space above the meta row already equals the space below the action bar
 * (VStack `pt-4` vs the footer's `pb-4`, both sitting inside the same wrapper
 * padding). Do not "fix" the spacing here.
 *
 * • `children` — variant chrome rendered under the title (reason box, fact
 *                chips, actions row, …).
 */
interface ArticleCardBaseProps {
  imageUrl?: string | null;
  titleEnglish?: string | null;
  titleOriginal?: string;
  sourceLanguage?: string;
  /** The article's id: the server's title for it replaces the phone's translation. */
  articleId?: string | null;
  pubDate?: string | null;
  languageCode?: string | null;
  publicationName?: string | null;
  countryCode?: string | null;
  /** Where the story is (`placeOf`), beside the flag in the meta row. */
  place?: string | null;
  /** Opens the publication page from the meta row's publication name. Absent:
   *  plain text. The name is hidden from VoiceOver; the card's "About
   *  {source}" accessibility action reaches the same page. */
  onPublicationPress?: () => void;
  isNew?: boolean;
  recyclingKey?: string;
  /** Dims the whole card (~0.55 opacity) — used to fade already-opened rows in
   *  the Earlier zone. No visual change when undefined. */
  dimmed?: boolean;
  /** Marks the card as already-read. Draws NO indicator — the eye glyph was
   *  deliberately removed — it only suppresses the NEW badge in the meta row.
   *  The seen mechanism itself is untouched. The Dashboard surfaces use this. */
  read?: boolean;
  /** Forwarded to the meta row: show the age label + NEW badge. Default true.
   *  The Feed sets it false — see ArticleMetaRow's `showRecency` doc. */
  showRecency?: boolean;
  /** Renders as a "floating" neumorphic card instead of the default `Card`
   *  chrome: rounded-2xl, a hairline low-opacity border, a subtle drop shadow,
   *  and the same `bg-background-0` surface tone the default Card already
   *  uses — just a touch more elevated-looking against the pure-black page.
   *  Used by Dashboard's list treatment (FactFeedScreen),
   *  which own the shared horizontal list inset (~12px) so the rounded edges
   *  read against the page. Vertical spacing between elements and the
   *  `read`/`dimmed` behaviors are unaffected. Default false — every other
   *  surface is pixel-identical. */
  flat?: boolean;
  onPress?: () => void;
  /** Set: a tap opens this route through a `Link` with Apple's zoom from the
   *  card (iOS 18+; elsewhere the default push), and `onPress` runs first as
   *  bookkeeping only. It must not navigate itself. */
  zoomHref?: Href;
  children?: React.ReactNode;
  /** A control row pinned at the bottom of the card, below the content region
   *  (e.g. the like/dislike action bar). When omitted the card is unchanged
   *  (pixel-identical). */
  footer?: React.ReactNode;
  /** Optional testID passthrough for the card's root Pressable — used by
   *  concrete card components to expose a stable, driver-targetable id
   *  (e.g. `card-${articleId}`). No visual/behavioral effect. */
  testID?: string;
  /**
   * Horizontal space, measured from the card's OUTER right edge, to keep clear
   * at the meta row — for a host that floats a control over the card's
   * top-right corner (the Saved list's delete button).
   *
   * Applied ONLY when there is no hero image — the case where the meta row IS
   * the card's top edge and sits directly under the floating control. With an
   * image the 192px hero pushes the meta row far below any such control, so
   * reserving there would indent the flag for no reason and change a layout
   * that is already correct.
   *
   * Reserving space is the fix, not nudging the button: the meta row is
   * right-aligned, so it runs UNDER an overlaid button no matter where the
   * button sits, and on an imageless card that button lands squarely on the
   * country flag.
   */
  metaRowRightReserve?: number;
  /** The ••• menu's actions as VoiceOver custom actions on the card itself
   *  (see `useArticleMenu`), so a screen-reader user reaches every action
   *  without finding the ••• button first. */
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (e: AccessibilityActionEvent) => void;
  /** The card's spoken priority (the chip's own label), read between the age
   *  and the language in the root's explicit label. */
  spokenPriority?: string | null;
  /** What the card's children say, read last in the root's label (the
   *  filtered-but-shown notice, the AI-note flag, the note as displayed). */
  spokenTail?: readonly (string | null | undefined | false)[];
  /** Other copies of this story (Feed card only). Non-null draws the
   *  "N similar articles" row under the footer; 0 keeps its height with the
   *  label hidden. Null/undefined: no row. */
  similarCount?: number | null;
  /** `reports`: the Feed's "N more reports" wording, shown whatever the global gate says. */
  similarVariant?: 'similar' | 'reports';
}

/** The content VStack's own horizontal padding (`px-4`). `metaRowRightReserve`
 *  is quoted from the card's outer edge, so this is subtracted to get the extra
 *  padding the meta row actually needs. */
const CARD_CONTENT_PADDING = 16;

const ArticleCardBaseImpl: React.FC<ArticleCardBaseProps> = ({
  imageUrl,
  titleEnglish,
  titleOriginal,
  sourceLanguage,
  articleId,
  pubDate,
  languageCode,
  publicationName,
  countryCode,
  place,
  onPublicationPress: ownPublicationPress,
  isNew = false,
  recyclingKey,
  dimmed = false,
  read = false,
  showRecency = true,
  flat = false,
  onPress: ownPress,
  zoomHref: ownHref,
  children,
  footer,
  testID,
  metaRowRightReserve = 0,
  accessibilityActions,
  onAccessibilityAction,
  spokenPriority,
  spokenTail,
  similarCount: similarCountProp,
  similarVariant = 'similar',
}) => {
  const { t } = useTranslation();
  const { onPress, zoomHref, onPublicationPress, locked } = useCardTaps({
    onPress: ownPress,
    zoomHref: ownHref,
    onPublicationPress: ownPublicationPress,
  });
  // The similar-articles line is off (owner) until it says something the order does not.
  const reports = similarVariant === 'reports';
  const similarCount = SIMILAR_ARTICLES_LINE_ENABLED || reports ? similarCountProp : undefined;
  const blurImages = useBlurImagesStore((s) => s.blurImages);
  // Two-step fallback: rewritten URL -> original -> placeholder. Keyed on
  // `imageUrl` inside the hook, so a recycled row cannot inherit the previous
  // article's failure. Skipped entirely under blur: at blurRadius 24 the extra
  // bytes are decoded only to be destroyed.
  const heroImage = useUpgradedImageSource(imageUrl, HERO_TARGET_PX, {
    enabled: !blurImages,
  });

  // No English title: the original with its own language, never the placeholder (which is app-language copy).
  const appLanguage = useAppLanguage();
  const titleRef = React.useRef<ViewInstance>(null);
  const headline = useShownHeadline(articleId, 'swap', titleRef);
  const pick = pickDisplayTitle({ titleEnglish, titleOriginal, originalLanguage: sourceLanguage ?? languageCode, appLanguage, serverTitle: headline.title });
  const hasTitle = !!(titleEnglish || titleOriginal);
  const displayTitle = pick?.text ?? t('feed.newsCluster');
  // The headline exactly as displayed (it may be the original or a
  // translation), for the root's spoken label.
  const [shownTitle, setShownTitle] = React.useState<string | null>(null);
  // Its translation failed: the glyph is hidden from VoiceOver, so the label says it.
  const [titleFailed, setTitleFailed] = React.useState(false);
  const [phoneShown, setPhoneShown] = React.useState(false);
  const serverShown = headline.title !== undefined && pick?.text === headline.title;
  const glyph = useTitleGlyph(articleId, serverShown, phoneShown && !serverShown);
  const meta = useArticleMetaStrings(pubDate, languageCode, publicationName);
  // The root's EXPLICIT label. Without one VoiceOver read all the card's text
  // run together: the headline twice (the hero's alt, then the title), icon
  // glyphs and the dev relevance readout. Reuses the strings the card shows,
  // in the order it is read: headline, publication, age, priority, language,
  // then what the children say.
  const spokenLabel = composeSpokenLabel([
    shownTitle ?? displayTitle,
    titleFailed ? t('feed.translationFailed') : null,
    glyph === 'improving' ? t('feed.improvingTranslation') : null,
    meta.publication,
    showRecency ? meta.age : null,
    spokenPriority,
    place,
    meta.language,
    ...(spokenTail ?? []),
    similarCount != null && similarCount >= 1 ? t(reports ? 'feed.moreReports' : 'feed.similarArticles', { count: similarCount }) : null,
  ]);
  // Unchanged meaning: a real image, not the placeholder. The h-48/h-28 band
  // split and metaRowRightReserve depend on it.
  const showImage = !!imageUrl && !heroImage.failed;

  const titleText = pick ? (
    <TranslatableDynamic
      as="heading"
      text={displayTitle}
      originalText={pick.originalText}
      viewOriginal={titleOriginal}
      originalLanguage={pick.originalLanguage ?? sourceLanguage ?? languageCode}
      textLanguage={pick.textLanguage}
      size="lg"
      className=""
      showToggle={false}
      failedGlyph="spokenByHost"
      onDisplayChange={(d) => {
        setShownTitle(d.displayedText);
        setTitleFailed(d.translationFailed);
        setPhoneShown(!d.showingOriginal && d.displayedLanguage === appLanguage);
      }}
    />
  ) : (
    <Heading size="lg">{displayTitle}</Heading>
  );

  const innerContent = (
    <>
      {/* Content region. */}
      <Box className="relative">
        {/* No image, no image region. The whole hero Box is gated, not just its
            contents: an imageless card starts at the meta row. Compact cards
            are untouched — they keep their placeholder, and their image column
            is width-driven, not height-driven. */}
        {showImage ? (
          <Box
            className={
              flat
                ? `relative w-full ${HERO_IMAGE_CLASS} overflow-hidden rounded-t-2xl`
                : `relative w-full ${HERO_IMAGE_CLASS} overflow-hidden rounded-t-lg`
            }
          >
            <Image
              source={{ uri: heroImage.uri! }}
              alt={displayTitle}
              className="w-full h-full"
              resizeMode="cover"
              recyclingKey={recyclingKey}
              onError={heroImage.onError}
              onLoad={(e) => {
                // Source resolution is only knowable here; never parse it from
                // the URL. Counts the decode that already happened, nothing
                // about the reader.
                recordHeroLoad({
                  upgraded: heroImage.upgraded,
                  sourceHeight: e?.source?.height ?? 0,
                  rewriteAttempted: !blurImages,
                  rewriteFellBack: heroImage.stage === 'original' && !blurImages,
                });
              }}
              blurRadius={blurImages ? 24 : undefined}
              // Feed heroes are decorative and arrive by the screenful, so their
              // fetch+decode must yield to anything the user is waiting on.
              // Chrome and avatars stay at the default `normal`.
              //
              // Note there is deliberately no downscaling prop here:
              // expo-image's `allowDownscaling` already defaults to true, so it
              // is ALREADY decoding to the view's size. `cachePolicy` is left
              // alone too — the app-wide `disk` default in
              // components/ui/image/index.tsx is the measured fix for 498 MB of
              // retained `CG image`, and this is exactly the surface that
              // produced it.
              priority="low"
            />
          </Box>
        ) : null}
        {/* When a footer is present it owns the bottom padding, so the content
            VStack drops its own (pb-0) to avoid a doubled gap. */}
        <VStack className={footer ? 'px-4 pt-4' : 'p-4'} space="sm">
          <Box
            testID="card-meta-row"
            style={
              metaRowRightReserve > 0 && !showImage
                ? { paddingRight: Math.max(0, metaRowRightReserve - CARD_CONTENT_PADDING) }
                : undefined
            }
          >
            <ArticleMetaRow
              pubDate={pubDate}
              languageCode={languageCode}
              publicationName={publicationName}
              countryCode={countryCode}
              variant="card"
              isNew={isNew}
              read={read}
              showRecency={showRecency}
              onPublicationPress={onPublicationPress}
              place={place}
            />
          </Box>
          {/* No title at all: the app's own fallback copy, already in the
              reader's language, never runtime-translated. */}
          <View ref={titleRef} collapsable={false} testID="headline-box" style={{ minHeight: headline.minHeight, pointerEvents: locked ? 'none' : 'auto' }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
              <View style={glyph ? { flexShrink: 1 } : { flex: 1 }}>
                {headline.swapped ? <Appear>{titleText}</Appear> : titleText}
              </View>
              {glyph ? (
                <View style={{ marginBottom: 6 }}>
                  <ImprovingTranslationIcon working={glyph === 'improving'} />
                </View>
              ) : null}
            </View>
          </View>
          {children}
        </VStack>
      </Box>
      {footer ? (
        // In setup a tap on the row is a tap on the card.
        <Box testID="card-footer" className={similarCount != null ? 'px-4 pt-2' : 'px-4 pb-4 pt-2'} style={{ pointerEvents: locked ? 'none' : 'auto' }}>
          {footer}
        </Box>
      ) : null}
      {similarCount != null ? (
        <Box className="px-4 pb-4 pt-1">
          <SimilarArticlesRow count={similarCount} variant={similarVariant} />
        </Box>
      ) : null}
    </>
  );

  // A title only in a language the reader lacks: not shown. No title at all keeps the placeholder.
  if (hasTitle && !pick) return null;

  const card = (
    <PressableCard
      testID={testID}
      // With a zoom Link the Link hands its own onPress down (ours, then the push).
      onPress={zoomHref ? undefined : onPress}
      dimmed={!!dimmed}
      accessibilityLabel={spokenLabel}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
    >
      {flat ? (
        // The Feed's card.
        <FlatCardSurface className="mb-3">{innerContent}</FlatCardSurface>
      ) : (
        // The same card box; the `Card` keeps its own padding, so the content sits where it always did.
        <FlatCardSurface className="mb-4">
          <Card variant="elevated" size="md" className="bg-transparent">
            {innerContent}
          </Card>
        </FlatCardSurface>
      )}
    </PressableCard>
  );
  if (!zoomHref) return card;
  return (
    <Link href={zoomHref} push asChild onPress={onPress}>
      <Link.AppleZoom>{card}</Link.AppleZoom>
    </Link>
  );
};

// Memoized (default shallow compare): with a stable onPress + flat view-model
// props, a row bails out of re-rendering when nothing it displays changed —
// mirrors the old ArticleSuggestionContainer.memo contract (perf A2).
export const ArticleCardBase = React.memo(ArticleCardBaseImpl);

export default ArticleCardBase;
