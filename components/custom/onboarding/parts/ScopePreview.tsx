// Onboarding's World and country news: the World tab's own list (ScopeArticleList) with every card a
// preview, so a tap shows the "read these once you're in the app" toast and never leaves the route
// (owner). The list is the page's only scroller; its loading, empty and offline states are the World tab's.
// Language, Places countries and the list key are taken exactly as WorldPages takes them.
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ScopeArticleList, { type ScopeListStatus } from '@/components/custom/explore/ScopeArticleList';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { deriveExploreScopes } from '@/lib/explore/scopes';
import { useWorldPages } from '@/lib/explore/world-pages';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useOnboardingDirection } from '../flow/direction';

interface ScopePreviewProps {
    /** The picked country, alpha-2; null for the World page. */
    country: string | null;
    onSettled: (status: ScopeListStatus) => void;
    testID: string;
}

/** Stands for the subject in the translated sentence; a private-use character no language uses. */
const MARK = '';
/** The floating Continue (54) and its gaps: the list ends clear of it. */
const CONTINUE_CLEARANCE = 110;

export default function ScopePreview({ country, onSettled, testID }: ScopePreviewProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { countries, loaded } = useWorldPages();
    const countriesKey = countries.join(',');
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const language = baseLang(appLanguage) ?? 'en';
    // [World, the country] when a country is given; an unknown code yields World alone.
    const scope = useMemo(() => {
        const [world, picked] = deriveExploreScopes([], country);
        return country ? (picked ?? world) : world;
    }, [country]);
    const readLater = useMemo(() => () => toastManager.showInfo(t('onboarding.v2.news.readLater')), [t]);

    // The sentence around the subject is translated with a marker and split on it, so a language that
    // puts the subject first or last still reads right.
    const [before, after = ''] = t('onboarding.v2.news.world', { place: MARK }).split(MARK);
    const leading = country ? (
        // The question above already shows the pick, so the news only needs a small heading (owner).
        <Text accessibilityRole="header" style={[styles.compactHeading, { color: colors.ink }, dir.text]}>
            {t('onboarding.v2.news.heading')}
        </Text>
    ) : (
        <View style={styles.header}>
            {/* The world page comes first; this says why it is here (owner). */}
            <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.news.worldIntro')}</Text>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }, dir.text]}>
                {before}
                {t('onboarding.v2.news.aroundWorld')}
                {after}
            </Text>
        </View>
    );

    return (
        <View style={styles.root} testID={testID}>
            <ScopeArticleList
                key={`${scope.id}:${language}:${countriesKey}`}
                scope={scope}
                language={language}
                countries={countries}
                enabled={loaded}
                bottomClearance={insets.bottom + CONTINUE_CLEARANCE}
                leading={leading}
                onPreviewPress={readLater}
                onSettled={onSettled}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1 },
    header: { gap: 6 },
    // The Heading size of the type scale.
    heading: { fontSize: 26, lineHeight: 37, fontWeight: '700' },
    compactHeading: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
    faint: { fontSize: 14, lineHeight: 20 },
});
