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

export function showReadLater(t: (key: 'onboarding.v2.news.readLater') => string): void {
    toastManager.showInfo(t('onboarding.v2.news.readLater'));
}

export function CompactNewsCard({ card }: { card: OnboardingCard }) {
    const { t } = useTranslation();
    const colors = useColors();
    return (
        <ArticleCompactCardBase
            testID={`onboarding-card-${card.articleId}`}
            imageUrl={card.imageUrl}
            titleEnglish={card.title}
            titleOriginal={card.titleOriginal ?? undefined}
            sourceLanguage={card.languageCode ?? undefined}
            pubDate={card.pubDate}
            languageCode={card.languageCode}
            countryCode={card.countryCode}
            publicationName={card.publicationName}
            recyclingKey={card.articleId}
            dimmed={card.leaving}
            onPress={() => showReadLater(t)}
            // The preferred-source star: it marks the reader's pick and never reorders.
            metaAccessory={card.starred ? <MaterialIcons {...DECORATIVE_ICON_A11Y} name="star" size={14} color={colors.accentMark} /> : undefined}
        />
    );
}

export function FullNewsCard({ card }: { card: OnboardingCard }) {
    const { t } = useTranslation();
    const why = card.why;
    const relevance = card.relevance ?? null;
    let note: React.ReactNode = null;
    if (why?.state === 'reading' || ((why?.state === 'writing' || why?.state === 'done') && relevance == null)) {
        note = <Shimmer label={t(why.state === 'reading' ? 'onboarding.v2.news.reading' : 'onboarding.v2.news.writing')} testID="onboarding-why-shimmer" />;
    } else if (why?.state === 'writing' && relevance != null) {
        note = <ReasonNote relevance={relevance} reason="" pendingMode="writing" testID="onboarding-why" />;
    } else if (why?.state === 'done' && relevance != null) {
        note = <ReasonNote relevance={relevance} reason={why.text ?? ''} testID="onboarding-why" />;
    }
    return (
        <ArticleCardBase
            testID={`onboarding-card-${card.articleId}`}
            imageUrl={card.imageUrl}
            titleEnglish={card.title}
            titleOriginal={card.titleOriginal ?? undefined}
            sourceLanguage={card.languageCode ?? undefined}
            pubDate={card.pubDate}
            languageCode={card.languageCode}
            publicationName={card.publicationName}
            countryCode={card.countryCode}
            recyclingKey={card.articleId}
            dimmed={card.leaving}
            flat
            onPress={() => showReadLater(t)}
        >
            {note}
        </ArticleCardBase>
    );
}
