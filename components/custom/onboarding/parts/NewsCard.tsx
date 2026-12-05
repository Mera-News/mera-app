// One onboarding preview: today's Feed cards with every action left out (no feedback, save, share,
// ••• or long press; owner). A page's first card is large and the rest compact; a fact page draws every
// card full, where Mera's note shows as it does on the Feed. A tap opens
// nothing: it says the article can be read once the reader is in the app (owner).
import React from 'react';
import { useTranslation } from 'react-i18next';

import { ArticleCardBase } from '@/components/custom/cards/ArticleCardBase';
import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import ReasonNote from '@/components/custom/cards/ReasonNote';
import { toastManager } from '@/lib/toast-manager';

import type { OnboardingCard } from '../flow/deps';
import Shimmer from './Shimmer';

type FactCard = Extract<OnboardingCard, { kind: 'fact' }>;

export function cardKey(card: OnboardingCard): string {
    return card.key;
}

function useReadLater() {
    const { t } = useTranslation();
    return () => toastManager.showInfo(t('onboarding.v2.news.readLater'));
}

type RowCard = Extract<OnboardingCard, { kind: 'row' }>;

/** A follow page: the compact card for a Feed row. */
export function CompactNewsCard({ card }: { card: RowCard }) {
    const readLater = useReadLater();
    const s = card.suggestion;
    return (
        <ArticleCompactCardBase
            testID={`onboarding-card-${cardKey(card)}`}
            recyclingKey={cardKey(card)}
            onPress={readLater}
            imageUrl={s.image_url}
            titleEnglish={s.title_en}
            titleOriginal={s.title_original ?? undefined}
            sourceLanguage={s.language_code ?? undefined}
            pubDate={s.firstPubDate ?? s.createdAt}
            languageCode={s.language_code}
            countryCode={s.country_code}
            publicationName={s.publication_name}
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
