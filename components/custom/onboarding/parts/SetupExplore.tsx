// Explore inside setup: the chips with ×, and the open tab's list, the same lists as Explore with every
// card a preview, so nothing leaves the route. `page` makes it the real Explore page without mounting
// the list again. The chips come first, with nothing above them (owner: no gap under the input).
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ExploreSides from '@/components/custom/explore/ExploreSides';
import PageSortChip from '@/components/custom/explore/PageSortChip';
import { PlaceArticleList } from '@/components/custom/explore/PlaceArticleList';
import PublicationArticleList from '@/components/custom/explore/PublicationArticleList';
import ScopeArticleList, { type ScopeListStatus } from '@/components/custom/explore/ScopeArticleList';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { CHIP_ROW_INSET } from '@/components/custom/nav/chip-row';
import PageStrip, { HEADER_SIDE_PAD } from '@/components/custom/nav/PageStrip';
import { PAGE_META, PAGE_SIDE_INSET, alpha2OfPage, type PageId } from '@/components/custom/nav/page-registry';
import type { PagePill } from '@/components/custom/nav/types';
import { countryPillLabel } from '@/components/custom/world/world-arrange';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { placeName } from '@/lib/explore/place-pages';
import { sideOfPage } from '@/lib/navigation/page-order';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { toastManager } from '@/lib/toast-manager';

import { useOnboardingDirection } from '../flow/direction';
import type { SetupTabs } from '../flow/setup-tabs';
import { useOnReconnect } from '../flow/use-on-reconnect';

/** Onboarding's one margin; `page` takes the tab pages' own. */
const SIDE_INSET = 20;
const nothing = () => {};

interface SetupExploreProps {
    readonly tabs: SetupTabs;
    /** The full Explore page on the open tab's side: the switch, search and + as pictures, no ×. */
    readonly page: boolean;
    /** Which tabs this setup page adds: only those carry ×, so Back is where a pick is taken off. */
    readonly own?: 'place' | 'publication';
    readonly bottomClearance: number;
    /** Once per opened list, when its first load settles. */
    readonly onSettled: (id: PageId, status: ScopeListStatus) => void;
}

export default function SetupExplore({ tabs, page, own = 'place', bottomClearance, onSettled }: SetupExploreProps) {
    const { t } = useTranslation();
    const dir = useOnboardingDirection();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const language = baseLang(appLanguage) ?? 'en';
    const displayNames = usePublicationDisplayStore((s) => s.names);
    const requestDisplay = usePublicationDisplayStore((s) => s.request);
    useEffect(() => {
        for (const p of tabs.pages) if (p.kind === 'publication') requestDisplay(p.pub.rawName);
    }, [tabs.pages, requestDisplay]);
    const places = useMemo(() => tabs.pages.flatMap((p) => (p.kind === 'place' ? [p.place] : [])), [tabs.pages]);
    const pills = useMemo(
        () =>
            tabs.pages.map((p): PagePill =>
                p.kind === 'publication'
                    ? { id: p.id, label: displayNames[p.pub.rawName] ?? p.pub.rawName }
                    : p.kind === 'place'
                      ? { id: p.id, label: placeName(p.place, places, t), icon: 'place' }
                      : p.kind === 'world'
                      ? { id: p.id, label: t(PAGE_META.world.labelKey) }
                      : { id: p.id, label: countryPillLabel(p.world.scope, appLanguage), flagAlpha2: alpha2OfPage(p.id) ?? undefined },
            ),
        [tabs.pages, places, t, appLanguage, displayNames],
    );
    const readLater = useMemo(() => () => toastManager.showInfo(t('onboarding.v2.news.readLater')), [t]);

    const active = tabs.pages.find((p) => p.id === tabs.activeId);
    // A list once opened stays mounted, so going back to its tab asks nothing again.
    const [opened, setOpened] = useState<readonly PageId[]>([]);
    if (tabs.loaded && !opened.includes(tabs.activeId)) setOpened([...opened, tabs.activeId]);
    const margin = page ? PAGE_SIDE_INSET : SIDE_INSET;
    const side = sideOfPage(tabs.activeId);
    // Explore's sort menu, drawn only, where the tab has a Latest.
    const sortMenu =
        page && (active?.kind === 'publication' || (active?.kind === 'country' && active.world.scope.countryCodeAlpha3)) ? (
            <View pointerEvents="none" {...DECORATIVE_ICON_A11Y}>
                <PageSortChip value="headlines" onChange={nothing} />
            </View>
        ) : undefined;

    return (
        <View style={styles.root} testID="setup-explore">
            {/* Setup runs before the restart that flips the layout, so the row mirrors itself. */}
            <View
                style={[{ paddingHorizontal: margin + HEADER_SIDE_PAD - CHIP_ROW_INSET }, dir.flip && { direction: dir.rtl ? 'rtl' : 'ltr' }]}
                testID="setup-explore-strip"
            >
                <PageStrip
                    tabLabel={t('tabs.exploreTitle')}
                    pages={page ? pills.filter((p) => sideOfPage(p.id) === side) : pills}
                    activeId={tabs.activeId}
                    onSelect={tabs.open}
                    top={page ? <ExploreSides side={side} onSelect={nothing} onSearch={nothing} /> : undefined}
                    onAdd={page ? nothing : undefined}
                    picture={page}
                    inlineRemove={!page}
                    removable={(id) => id !== 'world' && id.startsWith('pub:') === (own === 'publication')}
                    onRemovePill={(id) => void tabs.remove(id)}
                />
            </View>
            {tabs.pages.map((p) =>
                p.id === tabs.activeId || opened.includes(p.id) ? (
                    <View key={p.id} style={p.id === tabs.activeId ? styles.root : styles.hidden}>
                        <KeptList
                            page={p}
                            tabs={tabs}
                            language={language}
                            list={{ active: p.id === tabs.activeId, headerHeight: 0, sideInset: margin, bottomClearance, onPreviewPress: readLater, leading: p.id === tabs.activeId ? sortMenu : undefined }}
                            onSettled={onSettled}
                        />
                    </View>
                ) : null,
            )}
        </View>
    );
}

interface KeptListProps {
    readonly page: SetupTabs['pages'][number];
    readonly tabs: SetupTabs;
    readonly language: string;
    readonly list: {
        readonly active: boolean;
        readonly headerHeight: number;
        readonly sideInset: number;
        readonly bottomClearance: number;
        readonly onPreviewPress: () => void;
        readonly leading?: React.ReactNode;
    };
    readonly onSettled: SetupExploreProps['onSettled'];
}

/** One tab's list: the same component and props as WorldPages. */
function KeptList({ page, tabs, language, list, onSettled }: KeptListProps) {
    // The Places as they were when it first loaded: the home saved a moment later must not load it again.
    const [countries, setCountries] = useState<readonly string[] | null>(null);
    if (tabs.loaded && !countries) setCountries(tabs.countries);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useOnReconnect(failed, () => {
        setFailed(false);
        setAttempt((n) => n + 1);
    });
    const settled = (status: ScopeListStatus) => {
        setFailed(status === 'offline' || status === 'error');
        onSettled(page.id, status);
    };
    return page.kind === 'publication' ? (
        <PublicationArticleList
            {...list}
            key={`${language}:${attempt}`}
            publisherId={page.pub.publisherId}
            sourceNames={page.pub.sourceNames ?? [page.pub.rawName]}
            order="TOP_HEADLINES"
            onSettled={settled}
        />
    ) : page.kind === 'place' ? (
        <PlaceArticleList {...list} key={`${language}:${attempt}`} place={page.place} onSettled={settled} />
    ) : (
        <ScopeArticleList
            {...list}
            key={`${language}:${attempt}`}
            scope={page.world.scope}
            windowHours={24}
            language={language}
            countries={countries ?? tabs.countries}
            enabled={!!countries}
            onSettled={settled}
        />
    );
}

const styles = StyleSheet.create({ root: { flex: 1 }, hidden: { display: 'none' } });
