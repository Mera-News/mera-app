// A follow page's card: today's Feed compact card with every action left out (no feedback, save, share,
// ••• or long press; owner). A tap opens nothing: it says the article can be read once the reader is in
// the app (owner). A fact page is the Feed's fact screen as a preview (NewsPage).
import React from 'react';
import { useTranslation } from 'react-i18next';

import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import { toastManager } from '@/lib/toast-manager';

import type { OnboardingCard } from '../flow/deps';

export function cardKey(card: OnboardingCard): string {
    return card.key;
}

function useReadLater() {
    const { t } = useTranslation();
    return () => toastManager.showInfo(t('onboarding.v2.news.readLater'));
}

type RowCard = Extract<OnboardingCard, { kind: 'row' }>;

/** A follow page: the compact card for a Feed row. */
/** `tappable` false (the app's sheets, where the reader is already in the app): a tap does nothing. */
export function CompactNewsCard({ card, tappable = true }: { card: RowCard; tappable?: boolean }) {
    const readLater = useReadLater();
    const s = card.suggestion;
    return (
        <ArticleCompactCardBase
            testID={`onboarding-card-${cardKey(card)}`}
            recyclingKey={cardKey(card)}
            articleId={s.articleId}
            onPress={tappable ? readLater : undefined}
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
