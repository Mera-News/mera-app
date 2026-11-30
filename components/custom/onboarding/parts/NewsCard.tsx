// One onboarding preview: today's Feed cards with every action left out (no feedback, save, share,
// ••• or long press; owner). The compact card for world, country, follow and sources groups; the
// full card for a fact's group, where Mera's note shows as it does on the Feed. A tap opens
// nothing: it says the article can be read once the reader is in the app (owner).
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { ArticleCardBase } from '@/components/custom/cards/ArticleCardBase';
import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import ReasonNote from '@/components/custom/cards/ReasonNote';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import type { OnboardingCard } from '../flow/deps';
import Shimmer from './Shimmer';

type FactCard = Extract<OnboardingCard, { kind: 'fact' }>;

export function cardKey(card: OnboardingCard): string {
    return card.kind === 'headline' ? card.article._id : card.suggestion._id;
}

function useReadLater() {
    const { t } = useTranslation();
    return () => toastManager.showInfo(t('onboarding.v2.news.readLater'));
}

/** World, country, follow and sources: the compact card. */
export function CompactNewsCard({ card }: { card: Exclude<OnboardingCard, FactCard> }) {
    const colors = useColors();
    const readLater = useReadLater();
    const common = { testID: `onboarding-card-${cardKey(card)}`, recyclingKey: cardKey(card), onPress: readLater };
    if (card.kind === 'headline') {
        const a = card.article;
        return (
            <ArticleCompactCardBase
                {...common}
                imageUrl={a.image_url}
                titleEnglish={a.title_en ?? undefined}
                titleOriginal={a.title}
                sourceLanguage={a.original_language_code ?? undefined}
                pubDate={a.pubDate}
                languageCode={a.original_language_code}
                countryCode={a.publicationSource?.country_code}
                publicationName={a.publicationSource?.publication_name ?? null}
            />
        );
    }
    const s = card.suggestion;
    return (
        <ArticleCompactCardBase
            {...common}
            imageUrl={s.image_url}
            titleEnglish={s.title_en}
            titleOriginal={s.title_original ?? undefined}
            sourceLanguage={s.language_code ?? undefined}
            pubDate={s.firstPubDate ?? s.createdAt}
            languageCode={s.language_code}
            countryCode={s.country_code}
            publicationName={s.publication_name}
            // The preferred-source star: it marks the reader's pick and never reorders.
            metaAccessory={card.starred ? <MaterialIcons {...DECORATIVE_ICON_A11Y} name="star" size={14} color={colors.accentMark} /> : undefined}
        />
    );
}

/** A fact's group: the full card, with Mera's note as the Feed shows it once she has read the row. */
export function FullNewsCard({ card }: { card: FactCard }) {
    const { t } = useTranslation();
    const readLater = useReadLater();
    const s = card.suggestion;
    const note =
        card.why === 'reading' ? (
            <Shimmer label={t('onboarding.v2.news.reading')} testID="onboarding-why-shimmer" />
        ) : card.why === 'writing' ? (
            <ReasonNote relevance={s.relevance} reason="" pendingMode="writing" testID="onboarding-why" />
        ) : card.why === 'done' ? (
            <ReasonNote relevance={s.relevance} reason={s.reason} testID="onboarding-why" />
        ) : null;
    return (
        <ArticleCardBase
            testID={`onboarding-card-${s._id}`}
            imageUrl={s.image_url}
            titleEnglish={s.title_en}
            titleOriginal={s.title_original ?? undefined}
            sourceLanguage={s.language_code ?? undefined}
            pubDate={s.firstPubDate ?? s.createdAt}
            languageCode={s.language_code}
            publicationName={s.publication_name}
            countryCode={s.country_code}
            recyclingKey={s._id}
            // Discarded under the gate: it fades in place and leaves when the next group comes.
            dimmed={card.leaving}
            flat
            onPress={readLater}
        >
            {note}
        </ArticleCardBase>
    );
}
