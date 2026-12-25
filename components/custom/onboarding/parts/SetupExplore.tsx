// Explore inside setup: the chips with ×, and the open tab's list, the same lists as Explore with every
// card a preview, so nothing leaves the route. `page` makes it the real Explore page without mounting
// the list again. The chips come first, with nothing above them (owner: no gap under the input).
import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import PageSortChip from '@/components/custom/explore/PageSortChip';
import PublicationArticleList from '@/components/custom/explore/PublicationArticleList';
import ScopeArticleList, { type ScopeListStatus } from '@/components/custom/explore/ScopeArticleList';
import { CHIP_ROW_INSET } from '@/components/custom/nav/chip-row';
import PageStrip, { HEADER_SIDE_PAD } from '@/components/custom/nav/PageStrip';
import { PAGE_META, PAGE_SIDE_INSET, alpha2OfPage, type PageId } from '@/components/custom/nav/page-registry';
import type { PagePill } from '@/components/custom/nav/types';
import { countryPillLabel } from '@/components/custom/world/world-arrange';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { toastManager } from '@/lib/toast-manager';

import { useOnboardingDirection } from '../flow/direction';
import type { SetupTabs } from '../flow/setup-tabs';

/** Onboarding's one margin; `page` takes the tab pages' own. */
const SIDE_INSET = 20;
const nothing = () => {};

interface SetupExploreProps {
    readonly tabs: SetupTabs;
    /** The full Explore page: its title row, search and + as pictures, no ×. */
    readonly page: boolean;
    readonly bottomClearance: number;
    /** Once per opened list, when its first load settles. */
    readonly onSettled: (id: PageId, status: ScopeListStatus) => void;
}

export default function SetupExplore({ tabs, page, bottomClearance, onSettled }: SetupExploreProps) {
    const { t } = useTranslation();
    const dir = useOnboardingDirection();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const language = baseLang(appLanguage) ?? 'en';
    const displayNames = usePublicationDisplayStore((s) => s.names);
    const requestDisplay = usePublicationDisplayStore((s) => s.request);
    useEffect(() => {
        for (const p of tabs.pages) if (p.kind === 'publication') requestDisplay(p.pub.rawName);
    }, [tabs.pages, requestDisplay]);
    const pills = useMemo(
        () =>
            tabs.pages.map((p): PagePill =>
                p.kind === 'publication'
                    ? { id: p.id, label: displayNames[p.pub.rawName] ?? p.pub.rawName, icon: 'newspaper' }
                    : p.kind === 'world'
                      ? { id: p.id, label: t(PAGE_META.world.labelKey) }
                      : { id: p.id, label: countryPillLabel(p.world.scope, appLanguage), flagAlpha2: alpha2OfPage(p.id) ?? undefined },
            ),
        [tabs.pages, t, appLanguage, displayNames],
    );
    const readLater = useMemo(() => () => toastManager.showInfo(t('onboarding.v2.news.readLater')), [t]);

    const active = tabs.pages.find((p) => p.id === tabs.activeId);
    const margin = page ? PAGE_SIDE_INSET : SIDE_INSET;
    const settled = (status: ScopeListStatus) => onSettled(tabs.activeId, status);
    const list = {
        active: true,
        headerHeight: 0,
        sideInset: margin,
        bottomClearance,
        onPreviewPress: readLater,
        onSettled: settled,
    };
    // Explore's title: a sort menu (drawn only here) where the tab has a Latest.
    const headlines = t('sources.topHeadlines');
    const title = !page ? undefined : active?.kind === 'publication' || (active?.kind === 'country' && active.world.scope.countryCodeAlpha3) ? (
        <View accessible accessibilityRole="header" accessibilityLabel={headlines} pointerEvents="none">
            <PageSortChip value="headlines" onChange={nothing} />
        </View>
    ) : (
        headlines
    );

    return (
        <View style={styles.root} testID="setup-explore">
            {/* Setup runs before the restart that flips the layout, so the row mirrors itself. */}
            <View
                style={[{ paddingHorizontal: margin + HEADER_SIDE_PAD - CHIP_ROW_INSET }, dir.flip && { direction: dir.rtl ? 'rtl' : 'ltr' }]}
                testID="setup-explore-strip"
            >
                <PageStrip
                    tabLabel={t('tabs.exploreTitle')}
                    pages={pills}
                    activeId={tabs.activeId}
                    onSelect={tabs.open}
                    title={title}
                    onSearch={page ? nothing : undefined}
                    onAdd={page ? nothing : undefined}
                    picture={page}
                    inlineRemove={!page}
                    removable={(id) => id !== 'world'}
                    onRemovePill={(id) => void tabs.remove(id)}
                />
            </View>
            {/* Same component, props and key as WorldPages; keyed by tab too, as its pager is. */}
            {active?.kind === 'publication' ? (
                <PublicationArticleList
                    {...list}
                    key={`${active.pub.publisherId}:${language}`}
                    publisherId={active.pub.publisherId}
                    sourceNames={active.pub.sourceNames}
                    order="TOP_HEADLINES"
                />
            ) : active ? (
                <ScopeArticleList
                    {...list}
                    key={`${active.id}:${language}:${tabs.countries.join(',')}`}
                    scope={active.world.scope}
                    windowHours={24}
                    language={language}
                    countries={tabs.countries}
                    enabled={tabs.loaded}
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
