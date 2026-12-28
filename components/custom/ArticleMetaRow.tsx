import { Box } from '@/components/ui/box';
import { HStack } from '@/components/ui/hstack';
import PublicationNameButton from '@/components/custom/cards/PublicationNameButton';
import PublicationStar from '@/components/custom/cards/PublicationStar';
import { SourceCountryFlag } from '@/components/custom/SourceCountryFlag';
import { SourceFlag } from '@/components/custom/SourceFlag';
import { Text } from '@/components/ui/text';
import { useArticleMetaStrings } from '@/components/custom/article-meta-strings';
import { MaterialIcons } from '@expo/vector-icons';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';

type ArticleMetaRowVariant = 'card' | 'screen';

/** The language label's own cap ("Portuguese (Brazil)" fits). */
const LANGUAGE_MAX_WIDTH = 120;
/** The even gap between every segment of the left-grouped meta line. */
const META_GAP = 10;
/**
 * How far the tappable publication name's target reaches above and below its
 * line. Clamped to the gaps around this row so it never reaches the title
 * below: the card VStack's `p-4` top padding (14pt) above and its `space="sm"`
 * gap (7pt) below.
 */
const PUBLICATION_HIT = { above: 13, below: 7 } as const;

interface ArticleMetaRowProps {
    pubDate?: string | null;
    languageCode?: string | null;
    publicationName?: string | null;
    /** The original title is up: name the publication as it names itself. */
    originalName?: boolean;
    countryCode?: string | null;
    variant: ArticleMetaRowVariant;
    isNew?: boolean;
    /** Marks the article as already-read. Draws NO indicator of its own — the
     *  eye glyph was deliberately removed — but still SUPPRESSES the NEW badge,
     *  since a story you have already read is not new to you. Default false. */
    read?: boolean;
    /** Whether to render the trailing country flag. Default true. The compact
     *  card sets this false and shows the flag in its footer instead. */
    showFlag?: boolean;
    /**
     * Whether to render the leading recency slot. Default true.
     *
     * This covers the WHOLE slot — the clock glyph, the age label, AND the
     * green NEW badge, which shares it. That grouping is the point rather than
     * an accident of layout: both answer "has something arrived?", and the Feed
     * screen sets this false precisely to stop asking. Hiding only the text
     * would leave an orphan clock glyph next to a NEW pill.
     */
    showRecency?: boolean;
    /** A slot drawn first on a compact row, ahead of the age, flag and language. The compact card puts its priority chip here. */
    leadingAccessory?: React.ReactNode;
    /**
     * Makes the publication name open the publication page. On a CARD the name
     * is hidden from VoiceOver (the card root is one element and carries an
     * "About {source}" action instead); on the detail SCREEN it is its own
     * button, read "About {source}", with a trailing ⓘ.
     */
    onPublicationPress?: () => void;
    /** Replaces the computed age, same slot and clock glyph ("Opened today"
     *  on a History row). */
    ageText?: string | null;
    /** Where the story is (`placeOf` over its geo tags), drawn before the flag
     *  in the end slot. The only end-slot text that trims. */
    place?: string | null;
}

export const ArticleMetaRow: React.FC<ArticleMetaRowProps> = ({
    pubDate,
    languageCode,
    publicationName,
    originalName,
    countryCode,
    variant,
    isNew = false,
    read = false,
    showFlag = true,
    showRecency = true,
    leadingAccessory,
    onPublicationPress,
    ageText,
    place,
}) => {
    const { t } = useTranslation();
    // The shared 60s clock (lib/time-tick.ts). THIS is what keeps the age
    // honest: `formatTimeAgo` is pure, so the label is only ever as fresh as
    // the render that produced it — and every card above this row is
    // `React.memo`'d over a view-model that never changes, so without a source
    // of its own this row would render once and freeze ("37m ago" still
    // reading "37m ago" half an hour later).
    //
    // The hook subscribes HERE, in the leaf, deliberately on two counts: a
    // component's own store subscription re-renders it whatever its parents'
    // memo says, and the re-render stays inside this row — it cannot reach the
    // Dashboard's throttled section-order snapshot or any parent's row
    // derivation, which must NOT move on a clock tick.

    const isCard = variant === 'card';
    // Semantic inks, never the gluestack ramp (it inverts between themes).
    const ageColor = isCard ? 'font-medium text-ink-3' : 'text-ink-2';
    const secondaryColor = isCard ? 'font-medium text-ink-3' : 'text-ink-2';
    const colors = useColors();
    const iconColor = isCard ? colors.ink3 : colors.ink2;

    // Publication (exactly as stored, owner decision), age (the shared 60s
    // clock) and language (named in the reader's language), from the SAME
    // hook the card roots read for their spoken label.
    const { age, language, publication } = useArticleMetaStrings(pubDate, languageCode, publicationName, originalName);

    // No translate glyph on this row in ANY state, compact rows included
    // (owner decision): a failed translation is explained by the detail
    // screen's translation notice, so the row carries flag + language only.

    const showLanguageSlot = !!languageCode;
    const showPublicationSlot = !!publication;

    // ── The segments, shared by both layouts ────────────────────────────────
    const ageEl =
        showRecency ? (
                <HStack className="items-center" space="xs" style={{ flexShrink: 0 }} testID="meta-age-slot">
                    <MaterialIcons name="schedule" size={12} color={iconColor} {...DECORATIVE_ICON_A11Y} />
                    <Text size="xs" className={ageColor}>
                        {ageText ?? age}
                    </Text>
                    {/* No read indicator is drawn. `read` still SUPPRESSES the NEW
                        badge below — the seen mechanism is intact end to end (card
                        state, the "All caught up" partition, scoring); it is only
                        the eye glyph that is deliberately not shown. */}
                    {/* A read card never shows NEW — read wins. */}
                    {isCard && isNew && !read ? (
                        <Box className="px-2 py-0.5 rounded-full" style={{ backgroundColor: '#10B981' }}>
                            <Text size="xs" style={{ color: '#FFFFFF', fontWeight: '600' }}>
                                {t('feed.newBadge')}
                            </Text>
                        </Box>
                    ) : null}
                </HStack>
            ) : null;
    const languageEl =
        showLanguageSlot ? (
                <HStack className="items-center" space="xs" style={{ flexShrink: 0 }} testID="meta-language-slot">
                    {language ? (
                        <Text
                            size="xs"
                            className={secondaryColor}
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            // A long language name trims too, instead of
                            // squeezing the publication to nothing.
                            style={{ maxWidth: LANGUAGE_MAX_WIDTH }}
                        >
                            {language}
                        </Text>
                    ) : null}
                </HStack>
            ) : null;
    const flagEl =
        showFlag ? (
                <Box style={{ flexShrink: 0 }} testID="meta-flag">
                    {isCard ? (
                        <SourceFlag countryCode={countryCode} size="sm" iconClassName="text-ink-3" />
                    ) : (
                        <SourceCountryFlag countryCode={countryCode} iconClassName="text-ink-2" />
                    )}
                </Box>
            ) : null;

    const placeEl = place ? (
        <Text
            size="xs"
            className={secondaryColor}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={{ flexShrink: 1, minWidth: 0 }}
            testID="meta-place"
        >
            {place}
        </Text>
    ) : null;

    // Both layouts spread over three slots: start (flex 1), the age in the
    // centre (never trimmed), end (flex 1, pushed to the end edge). Row
    // direction mirrors itself in right-to-left languages.
    const slots = (start: React.ReactNode, end: React.ReactNode) => (
        <HStack className="items-center" style={{ gap: META_GAP }} testID="meta-row">
            <HStack className="items-center" style={{ flex: 1, minWidth: 0 }} testID="meta-slot-start">
                {start}
            </HStack>
            <HStack className="items-center" style={{ flexShrink: 0 }} testID="meta-slot-centre">
                {ageEl}
            </HStack>
            <HStack className="items-center" style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end' }} testID="meta-slot-end">
                {end}
            </HStack>
        </HStack>
    );

    // COMPACT rows (no publication in this row; the publisher sits in their
    // footer): the priority chip at the start.
    if (!showPublicationSlot) {
        // No chip (a plain compact card, not a suggestion): the age leads at the start edge (owner).
        if (!leadingAccessory) {
            return (
                <HStack className="items-center" style={{ gap: META_GAP }} testID="meta-row">
                    <HStack className="items-center" style={{ flexShrink: 0 }} testID="meta-slot-start">
                        {ageEl}
                    </HStack>
                    <HStack
                        className="items-center"
                        space="xs"
                        style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end' }}
                        testID="meta-flag-language"
                    >
                        {placeEl}
                        {flagEl}
                        {languageEl}
                    </HStack>
                </HStack>
            );
        }
        return slots(
            <HStack className="items-center" style={{ flexShrink: 0 }} testID="meta-leading">
                {leadingAccessory}
            </HStack>,
            // The flag sits immediately left of the language (owner).
            <HStack className="items-center" space="xs" style={{ flexShrink: 1, minWidth: 0 }} testID="meta-flag-language">
                {placeEl}
                {flagEl}
                {languageEl}
            </HStack>,
        );
    }

    // The publication name, tappable when the host passes a handler.
    const publicationNameEl = (text: React.ReactElement) =>
        onPublicationPress ? (
            <PublicationNameButton
                testID="meta-publication-button"
                variant={isCard ? 'card' : 'screen'}
                a11yLabel={isCard ? undefined : t('publicationPage.aboutSourceA11y', { source: publication })}
                infoColor={iconColor}
                onPress={onPublicationPress}
                hitAbove={PUBLICATION_HIT.above}
                hitBelow={PUBLICATION_HIT.below}
            >
                {text}
            </PublicationNameButton>
        ) : (
            text
        );

    // CARD and DETAIL rows with a publication: the publication at the start,
    // trimmed with "…" when the line is full; age, flag and language never trim.
    //
    //   |📰 De Telegraaf        🕒 22h        🇳🇱 Dutch|
    const flagAndLanguage = (
        <HStack className="items-center" space="xs" style={{ flexShrink: 1, minWidth: 0 }}>
            {placeEl}
            {flagEl}
            {showLanguageSlot && language ? (
                <HStack className="items-center" space="xs" style={{ flexShrink: 0 }} testID="meta-language-slot">
                    <Text
                        size="xs"
                        className={secondaryColor}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        style={{ maxWidth: LANGUAGE_MAX_WIDTH }}
                    >
                        {language}
                    </Text>
                </HStack>
            ) : null}
        </HStack>
    );

    const publicationSlot = (
        <HStack
            className="items-center"
            space="xs"
            style={{ flexShrink: 1, minWidth: 0 }}
            testID="meta-publication-slot"
        >
            <MaterialIcons name="newspaper" size={12} color={iconColor} {...DECORATIVE_ICON_A11Y} />
            <PublicationStar name={publicationName} />
            {publicationNameEl(
                <Text
                    size="xs"
                    bold
                    className={secondaryColor}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{ flexShrink: 1, }}
                >
                    {publication}
                </Text>,
            )}
        </HStack>
    );

    return slots(publicationSlot, flagAndLanguage);
};

export default ArticleMetaRow;
