import AllPublicationsList from '@/components/custom/explore/AllPublicationsList';
import ExploreSides from '@/components/custom/explore/ExploreSides';
import ExploreSetupSheet from '@/components/custom/explore/ExploreSetupSheet';
import { commitExploreDraft, withStoredTowns, type DraftPage, type ExploreCommitResult, type ExploreDraft } from '@/components/custom/explore/explore-setup-draft';
import NoPublications from '@/components/custom/explore/NoPublications';
import { PlaceArticleList } from '@/components/custom/explore/PlaceArticleList';
import PageSortChip, { type ExploreSort } from '@/components/custom/explore/PageSortChip';
import PublicationArticleList, { CountryLatestList } from '@/components/custom/explore/PublicationArticleList';
import ScopeArticleList, { type ExploreWindowHours } from '@/components/custom/explore/ScopeArticleList';
import { useExplorePages, type ExplorePage } from '@/components/custom/explore/use-explore-pages';
import { PAGE_META, alpha2OfPage, type PageId } from '@/components/custom/nav/page-registry';
import { consumePendingPage, peekPendingPage, setPendingPage, usePendingPageRequest } from '@/components/custom/nav/navigate-to-page';
import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import {
    removeExplorePageWithUndo,
} from '@/components/custom/publication-preferences/follow-publication';
import { addPlacePage, foldedName, placeName, removePlacePage, shownRegion } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { localizedCountryName } from '@/components/custom/publication-preferences/country-search';
import { addPublicationTab, removePublicationTab } from '@/lib/explore/publication-tabs';
import { addWorldCountry, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { hapticSelection } from '@/lib/haptics';
import { ALL_PUBLICATIONS_PAGE, setWorldPageOrder, sideOfPage, usePageOrderStore, withSideOrder, type ExploreSide } from '@/lib/navigation/page-order';
import { bumpTranslationEpoch } from '@/lib/translation-queue';
import { toastManager } from '@/lib/toast-manager';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArticleService } from '@/lib/article-service';
import { effectivePick, topicLabel } from '@/lib/explore/topic-filter';
import type { CanonicalTopic, CanonicalTopicFacet } from '@/lib/generated/graphql-types';
import { PLACE_TABS_ENABLED, WORLD_TOPIC_PILL_ENABLED } from '@/lib/config/feature-gates';
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { useIsOnline } from '@/lib/stores/network-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import WorldTopicPill from './WorldTopicPill';
import { countryPillLabel } from './world-arrange';

const DEFAULT_WINDOW: ExploreWindowHours = 24;

/** One side's tabs, as the reader has them now, into the one stored order. */
const saveOrder = (side: ExploreSide, ids: readonly string[]) => {
    const { stored } = usePageOrderStore.getState();
    setWorldPageOrder(withSideOrder(stored, side, side === 'publications' || PLACE_TABS_ENABLED ? ids : withStoredTowns(stored ?? [], ids)));
};

/**
 * The Explore tab, in two sides (owner), each with its own chips and its own +,
 * in the reader's order (`useExplorePages`; one stored order holds both):
 *  - Places: World, the country pages, the region and town tabs.
 *  - Publications: one page per publication tab, after All, their newest stories
 *    together (`AllPublicationsList`).
 * The switch at the top is For you's; the side stays as it was left while the
 * app runs, and a request for a page (a link, a shortcut) opens the side it is on.
 * A World or country page is a `ScopeArticleList` (server-paginated top headlines,
 * nothing scored or stored), always the last 24 hours; a publication page is its
 * latest news (`PublicationArticleList`).
 *
 * The Top headlines / Latest menu starts the list of a country and of a publication:
 * one choice for every page, held in memory only, so a relaunch opens on Top
 * headlines. World and All have no such menu. A country's Latest is newest first
 * (`CountryLatestList`), without the topic pick or the reader's Places; a server
 * that ignores the order latches country pages back to Headlines.
 *
 * The + chip opens the setup sheet (a draft, written on Done or on a
 * publication's +). A long press on a chip shows × on every chip but World
 * (× removes with Undo) and lifts the chip, which can be dragged to a new place.
 *
 * The search icon in the header opens the full-screen Search route, a root
 * push, so this tab stays mounted underneath and Cancel lands where it was.
 */
export function WorldPages() {
    const { t } = useTranslation();
    const { pages, loaded, countries, tabs, muted } = useExplorePages();
    const countriesKey = countries.join(',');
    const listEndClearance = useListEndClearance();
    const [side, setSide] = useState<ExploreSide>(() => sideOfPage(peekPendingPage('world') ?? 'world'));
    // A page asked for from elsewhere opens on its own side; TabPages then takes the request.
    const request = usePendingPageRequest();
    useEffect(() => {
        const wanted = peekPendingPage('world');
        if (wanted) setSide(sideOfPage(wanted));
    }, [request]);
    const openSide = useCallback((next: ExploreSide) => {
        // The reader chose: an unanswered request no longer applies.
        consumePendingPage('world');
        void hapticSelection();
        bumpTranslationEpoch(`side:${next}`);
        setSide(next);
    }, []);
    const online = useIsOnline();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const [setupOpen, setSetupOpen] = useState(false);
    // Mounted per open, so each open starts from the saved pages.
    const [setupKey, setSetupKey] = useState(0);
    // Done's writes, awaited once the sheet is gone.
    const commitRef = useRef<Promise<ExploreCommitResult> | null>(null);
    const language = baseLang(appLanguage) ?? 'en';

    // Topic filter. The pick is tab-session state only: never stored, never in a URL, never logged.
    const [pick, setPick] = useState<string | null>(null);
    const [topics, setTopics] = useState<readonly CanonicalTopic[]>([]);
    const [pageFacets, setPageFacets] = useState<Readonly<Record<string, readonly CanonicalTopicFacet[]>>>({});
    const [activeId, setActiveId] = useState<string | null>(null);
    const [latched, setLatched] = useState(false);
    // Top headlines / Latest for every page at once: in memory only, never stored.
    const [chosenSort, setChosenSort] = useState<ExploreSort>('headlines');
    const [countryLatestOff, setCountryLatestOff] = useState(false);
    const latchCountryLatest = useCallback(() => setCountryLatestOff(true), []);
    const hasLatest = useCallback(
        (p: ExplorePage | undefined) => p?.kind === 'publication' || (p?.kind === 'country' && !countryLatestOff && !!p.world.scope.countryCodeAlpha3),
        [countryLatestOff],
    );
    const sortOf = useCallback((p: ExplorePage | undefined): ExploreSort => (hasLatest(p) ? chosenSort : 'headlines'), [hasLatest, chosenSort]);
    useEffect(() => {
        let live = true;
        ArticleService.getCanonicalTopics().then(
            (r) => live && setTopics(r),
            () => live && setTopics([]),
        );
        return () => {
            live = false;
        };
    }, []);
    useEffect(() => {
        if (latched) setPick(null);
    }, [latched]);

    // Display sites show the display name; the store re-renders this on a landed name. Writes keep rawName.
    const displayNames = usePublicationDisplayStore((s) => s.names);
    const requestDisplay = usePublicationDisplayStore((s) => s.request);
    useEffect(() => {
        for (const p of pages) if (p.kind === 'publication') requestDisplay(p.pub.rawName);
    }, [pages, requestDisplay]);
    const places = useMemo(() => pages.flatMap((p) => (p.kind === 'place' ? [p.place] : [])), [pages]);
    const pageLabel = useCallback(
        (p: ExplorePage) => {
            if (p.kind === 'publication') return displayNames[p.pub.rawName] ?? p.pub.rawName;
            if (p.kind === 'place') return placeName(p.place, places, t);
            return p.kind === 'world' ? t(PAGE_META.world.labelKey) : countryPillLabel(p.world.scope, appLanguage);
        },
        [t, displayNames, appLanguage, places],
    );
    // Two town or region tabs of one name are read and removed with what they lie in.
    const twinName = useCallback(
        (p: ExplorePage): string | undefined => {
            if (p.kind !== 'place') return undefined;
            const name = pageLabel(p);
            if (places.filter((o) => foldedName(placeName(o, places, t)) === foldedName(name)).length < 2) return undefined;
            const alpha3 = alpha2ToAlpha3(p.place.countryCode) ?? p.place.countryCode;
            return `${name}, ${(p.place.city && shownRegion(p.place, places)) || localizedCountryName(alpha3, appLanguage)}`;
        },
        [places, pageLabel, t, appLanguage],
    );
    const pills: PagePill[] = useMemo(
        () =>
            pages.map((p): PagePill =>
                p.kind === 'country'
                    ? { id: p.id, label: pageLabel(p), flagAlpha2: alpha2OfPage(p.id) ?? undefined }
                    : p.kind === 'place'
                      ? { id: p.id, label: pageLabel(p), a11yLabel: twinName(p), icon: 'place' }
                      : { id: p.id, label: pageLabel(p) },
            ),
        [pages, pageLabel, twinName],
    );
    const sidePills: PagePill[] = useMemo(() => {
        const own = pills.filter((p) => sideOfPage(p.id) === side);
        if (side === 'places') return own;
        return [{ id: ALL_PUBLICATIONS_PAGE, label: t('explore.allPublications'), fixed: true, hidden: own.length === 0 }, ...own];
    }, [pills, side, t]);
    const draftPages: DraftPage[] = useMemo(
        () =>
            pages.map((p): DraftPage =>
                p.kind === 'publication'
                    ? { kind: 'publication', id: p.id, label: pageLabel(p), pub: p.pub }
                    : p.kind === 'place'
                      ? { kind: 'place', id: p.id, label: pageLabel(p), place: p.place }
                      : p.kind === 'world'
                      ? { kind: 'world', id: 'world', label: pageLabel(p) }
                      : { kind: 'country', id: p.id, label: pageLabel(p), alpha2: alpha2OfPage(p.id) ?? '' },
            ),
        [pages, pageLabel],
    );

    const openSetup = useCallback(() => {
        // A draft taken before the tabs are read would save an order without them.
        if (!loaded) return;
        setSetupKey((k) => k + 1);
        setSetupOpen(true);
    }, [loaded]);
    const onDone = useCallback((draft: ExploreDraft) => {
        // A second tap (Done or a +) while the sheet slides out must not commit twice.
        if (commitRef.current) return;
        commitRef.current = commitExploreDraft(draft, {
            removeCountry: removeWorldCountry,
            addCountry: addWorldCountry,
            removePlace: removePlacePage,
            addPlace: addPlacePage,
            addTab: addPublicationTab,
            removeTab: removePublicationTab,
            saveOrder: (ids) => saveOrder(side, ids),
        }).then((res) => {
            if (draft.added) setPendingPage(draft.added);
            return res;
        });
        setSetupOpen(false);
    }, [side]);
    // The sheet is gone: then the failure toast (a toast raised while the sheet still closes is lost on Android).
    const onSetupClosed = useCallback(() => {
        const commit = commitRef.current;
        commitRef.current = null;
        if (!commit) return;
        commit.then(
            (res) => {
                if (res.failed > 0) toastManager.showInfo(t('you.sources.saveError'));
            },
            (error) => logger.captureException(error, { tags: { component: 'WorldPages', method: 'commitExploreDraft' } }),
        );
    }, [t]);

    const onRemovePage = useCallback(
        (id: PageId) => {
            const page = pages.find((p) => p.id === id);
            if (!page || page.kind === 'world') return;
            const label = twinName(page) ?? pageLabel(page);
            const removable =
                page.kind === 'publication'
                    ? { kind: 'publication' as const, id: page.id, pub: page.pub }
                    : page.kind === 'place'
                      ? { kind: 'place' as const, id: page.id, place: page.place }
                      : { kind: 'country' as const, id: page.world.id, alpha2: alpha2OfPage(page.id) ?? '' };
            void removeExplorePageWithUndo(
                removable,
                label,
                t,
                { removeCountry: removeWorldCountry, addCountry: addWorldCountry },
                pages.map((p) => p.id),
            );
        },
        [pages, pageLabel, twinName, t],
    );
    const openSearch = useCallback(() => router.push('/logged-in/search'), []);

    const reportFacets = useCallback(
        (pageId: string) =>
            (facets: readonly CanonicalTopicFacet[] | null, supported: boolean, active: boolean) => {
                // Active first: a page still loading must not show the last page's counts.
                if (active) setActiveId(pageId);
                if (!facets) return;
                if (!supported) return setLatched(true);
                setPageFacets((prev) => (prev[pageId] === facets ? prev : { ...prev, [pageId]: facets }));
            },
        [],
    );
    const pickTopic = topics.find((tp) => tp.id === pick);
    const pickName = pickTopic ? topicLabel(t, pickTopic) : null;

    const renderPage = useCallback(
        ({ pageId, active, header }: PageRenderProps) => {
            const markActive = () => setActiveId(pageId);
            if (pageId === ALL_PUBLICATIONS_PAGE) {
                // Before the tabs are read there is nothing to say about them.
                if (!loaded) return null;
                if (tabs.length === 0) {
                    return <NoPublications active={active} headerHeight={header.headerHeight} bottomClearance={listEndClearance} onActive={markActive} onFind={openSetup} />;
                }
                return (
                    <AllPublicationsList
                        key={language}
                        publications={tabs}
                        onActive={markActive}
                        active={active}
                        headerHeight={header.headerHeight}
                        scrollHandler={header.scrollHandler}
                        bottomClearance={listEndClearance}
                    />
                );
            }
            const page = pages.find((p) => p.id === pageId);
            if (!page) return null;
            const sort = sortOf(page);
            const sortMenu = hasLatest(page) ? <PageSortChip value={chosenSort} onChange={setChosenSort} /> : undefined;
            if (page.kind === 'publication') {
                return (
                    <PublicationArticleList
                        // An app-language or sort change is a fresh list.
                        key={`${page.pub.publisherId}:${language}:${sort}`}
                        publisherId={page.pub.publisherId}
                        sourceNames={page.pub.sourceNames ?? [page.pub.rawName]}
                        order={sort === 'latest' ? 'NEWEST' : 'TOP_HEADLINES'}
                        leading={sortMenu}
                        onActive={markActive}
                        active={active}
                        headerHeight={header.headerHeight}
                        scrollHandler={header.scrollHandler}
                        bottomClearance={listEndClearance}
                    />
                );
            }
            if (page.kind === 'place') {
                return (
                    <PlaceArticleList
                        key={`${page.id}:${language}`}
                        place={page.place}
                        onActive={markActive}
                        active={active}
                        headerHeight={header.headerHeight}
                        scrollHandler={header.scrollHandler}
                        bottomClearance={listEndClearance}
                    />
                );
            }
            if (page.kind === 'country' && sort === 'latest' && page.world.scope.countryCodeAlpha3) {
                return (
                    <CountryLatestList
                        key={`latest:${page.world.scope.countryCodeAlpha3}:${language}`}
                        alpha3={page.world.scope.countryCodeAlpha3}
                        onActive={markActive}
                        onOrderIgnored={latchCountryLatest}
                        leading={sortMenu}
                        active={active}
                        headerHeight={header.headerHeight}
                        scrollHandler={header.scrollHandler}
                        bottomClearance={listEndClearance}
                    />
                );
            }
            // A page not yet answered has no facets: ask with the pick as is.
            const facets = pageFacets[pageId];
            const topicId = facets ? effectivePick(pick, facets) : pick;
            return (
                <ScopeArticleList
                    // A topic, app-language or Places change is a fresh list: new first page,
                    // cursor and generation. The pager keys the panel by page id.
                    key={`${DEFAULT_WINDOW}:${topicId ?? ''}:${language}:${countriesKey}:${sort}`}
                    leading={sortMenu}
                    topicId={topicId}
                    language={language}
                    countries={countries}
                    pickLabel={pickName}
                    onFacets={reportFacets(pageId)}
                    scope={page.world.scope}
                    windowHours={DEFAULT_WINDOW}
                    active={active}
                    // Gate the QUERY, not the mount: before locations emit, the
                    // country pages are the device-country fallback.
                    enabled={loaded}
                    headerHeight={header.headerHeight}
                    scrollHandler={header.scrollHandler}
                    bottomClearance={listEndClearance}
                />
            );
        },
        [pages, loaded, listEndClearance, pageFacets, pick, pickName, reportFacets, language, countries, countriesKey, sortOf, latchCountryLatest, tabs, openSetup, hasLatest, chosenSort],
    );

    const activeFacets = activeId ? pageFacets[activeId] : undefined;
    const activePage = pages.find((p) => p.id === activeId);
    // A set pick keeps the pill (and its ✕) while the next page loads.
    // Latest takes no topic pick, so the pill hides there.
    const showPill =
        WORLD_TOPIC_PILL_ENABLED &&
        !!activePage && sortOf(activePage) !== 'latest' && activePage.kind !== 'place' &&
        online && !latched && topics.length > 0 && (!!pick || !!activeFacets?.some((f) => f.count > 0));

    return (
        <>
            <TabPages
                tab="world"
                pages={sidePills}
                group={side}
                renderPage={renderPage}
                top={<ExploreSides side={side} onSelect={openSide} onSearch={openSearch} />}
                removablePage={(id) => id !== 'world' && id !== ALL_PUBLICATIONS_PAGE}
                onRemovePage={onRemovePage}
                // Before the tabs are read, an order saved here would be one without them.
                onReorderPages={loaded ? (ids) => saveOrder(side, ids) : undefined}
                onAddPages={openSetup}
                testID="world-pages"
            />
            {showPill ? <WorldTopicPill topics={topics} facets={activeFacets ?? []} pick={pick} onPick={setPick} /> : null}
            {setupKey > 0 ? (
                <ExploreSetupSheet
                    key={setupKey}
                    visible={setupOpen}
                    side={side}
                    pages={draftPages.filter((p) => sideOfPage(p.id) === side)}
                    placeCountries={countries}
                    tabs={tabs}
                    muted={muted}
                    onDone={onDone}
                    onClose={() => setSetupOpen(false)}
                    onClosed={onSetupClosed}
                />
            ) : null}
        </>
    );
}

export default WorldPages;
