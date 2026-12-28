import { AddField, AddList, queueWrite, useHasWords } from '@/components/custom/explore/ExploreAdd';
import ExploreSides from '@/components/custom/explore/ExploreSides';
import ExploreTip, { tipRoom } from '@/components/custom/explore/ExploreTip';
import NoPublications from '@/components/custom/explore/NoPublications';
import { PlaceArticleList } from '@/components/custom/explore/PlaceArticleList';
import PageSortChip, { type ExploreSort } from '@/components/custom/explore/PageSortChip';
import PublicationArticleList, { CountryLatestList } from '@/components/custom/explore/PublicationArticleList';
import ScopeArticleList, { type ExploreWindowHours } from '@/components/custom/explore/ScopeArticleList';
import { useExplorePages, type ExplorePage } from '@/components/custom/explore/use-explore-pages';
import { PAGE_META, alpha2OfPage, type PageId } from '@/components/custom/nav/page-registry';
import { consumePendingPage, peekPendingPage, usePendingPageRequest } from '@/components/custom/nav/navigate-to-page';
import TabPages, { HEADER_HEIGHT } from '@/components/custom/nav/TabPages';
import { OriginalToggle, OriginalViewContext, useOriginalView, usePublicationNames } from '@/components/custom/original-view/OriginalView';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import { removeSetupPlace, removeSetupPublication } from '@/components/custom/onboarding/flow/setup-answers';
import { removeExplorePageWithUndo } from '@/components/custom/publication-preferences/follow-publication';
import { placesAdded } from '@/components/custom/setup/use-setup-added';
import { foldedName, placeName, removePlacePage, shownRegion } from '@/lib/explore/place-pages';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import { localizedCountryName } from '@/components/custom/publication-preferences/country-search';
import { addWorldCountry, removeWorldCountry } from '@/lib/explore/world-pages';
import { hapticSelection } from '@/lib/haptics';
import { setWorldPageOrder, sideOfPage, usePageOrderStore, withSideOrder, withStoredTowns, type ExploreSide } from '@/lib/navigation/page-order';
import { bumpTranslationEpoch } from '@/lib/translation-queue';
import { TAB_BAR_HEIGHT, useListEndClearance, useTabBarTop } from '@/lib/navigation/tab-bar';
import { reportSetupBand, useSetupCardRoom, useSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { toastManager } from '@/lib/toast-manager';
import { ArticleService } from '@/lib/article-service';
import { effectivePick, topicLabel } from '@/lib/explore/topic-filter';
import type { CanonicalTopic, CanonicalTopicFacet } from '@/lib/generated/graphql-types';
import { PLACE_TABS_ENABLED, WORLD_TOPIC_PILL_ENABLED } from '@/lib/config/feature-gates';
import { useIsOnline } from '@/lib/stores/network-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import WorldTopicPill from './WorldTopicPill';
import { countryPillLabel } from './world-arrange';

const DEFAULT_WINDOW: ExploreWindowHours = 24;
/** A side with no tab still draws its header over the empty frame: a page with no chip. */
const NO_PUBLICATION_PAGE = 'pub:none' as PageId;
/** A double tap's second tap: it must not reach what came under the finger. */
const REST_MS = 500;
/** The questions Explore answers, and the side each is about. */
const SETUP_SIDE: Partial<Record<SetupStep, ExploreSide>> = { live: 'places', trust: 'publications' };

/** What setup's dimming leaves bright here: the field's row, or the whole page down to just inside the card. */
function useSetupBright(bright: 'field' | 'list' | 'page' | null) {
    const step = useSetupStep();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const measured = useTabBarTop();
    const card = Math.max(0, useSetupCardRoom() - 24);
    // As TabPages and SetupCard place the header and the card.
    const headerTop = Math.max(insets.top, Platform.OS === 'ios' ? (initialWindowMetrics?.insets.top ?? 0) : 0);
    // Inside a tab the insets already hold the bar, so only the window's own tell an early measure from it.
    const bare = initialWindowMetrics?.insets.bottom ?? 0;
    const barTop = measured !== null && measured > bare ? measured : bare + TAB_BAR_HEIGHT;
    const top = bright === 'page' ? 0 : headerTop;
    const band = !bright
        ? null
        : bright === 'field'
          ? HEADER_HEIGHT
          : height - barTop - 12 - card + 22 - top;
    useEffect(() => {
        if (band === null) return undefined;
        reportSetupBand({ top, height: band });
        return () => reportSetupBand(null);
    }, [top, band, step]);
}

/** × in setup takes back what the pick wrote, and there is no Undo. */
function removeInSetup(page: ExplorePage, pages: readonly ExplorePage[], failed: () => void): void {
    const { stored } = usePageOrderStore.getState();
    if (stored?.includes(page.id)) setWorldPageOrder(stored.filter((id) => id !== page.id));
    queueWrite(async () => {
        if (page.kind === 'publication') return removeSetupPublication(page.pub);
        if (page.kind === 'place') await removePlacePage(page.id);
        else await removeWorldCountry(alpha2OfPage(page.id) ?? '');
        await removeSetupPlace(
            page.id,
            pages.filter((p) => p.id !== page.id),
        );
    }, failed);
}

/** One side's tabs, as the reader has them now, into the one stored order. */
const saveOrder = (side: ExploreSide, ids: readonly string[]) => {
    const { stored } = usePageOrderStore.getState();
    setWorldPageOrder(withSideOrder(stored, side, side === 'publications' || PLACE_TABS_ENABLED ? ids : withStoredTowns(stored ?? [], ids)));
};

/**
 * The Explore tab, in two sides (owner), each with its own chips,
 * in the reader's order (`useExplorePages`; one stored order holds both):
 *  - Places: World, the country pages, the region and town tabs.
 *  - Publications: one page per publication tab; with none, the empty frame.
 * The switch at the top is For you's; the side stays as it was left while the
 * app runs, and a request for a page (a link, a shortcut) opens the side it is on.
 * A World or country page is a `ScopeArticleList` (server-paginated top headlines,
 * nothing scored or stored), always the last 24 hours; a publication page is its
 * latest news (`PublicationArticleList`).
 *
 * The Top headlines / Latest menu starts the list of a country and of a publication:
 * one choice for every page, held in memory only, so a relaunch opens on Top
 * headlines. World has no such menu. A country's Latest is newest first
 * (`CountryLatestList`), without the topic pick or the reader's Places; a server
 * that ignores the order latches country pages back to Headlines.
 *
 * The button at the top adds a tab to the open side: its field takes the switch's
 * place and its matches lie under the tabs (`ExploreAdd`); a pick closes it. A long press on a chip shows × on every chip but World
 * (× removes with Undo) and lifts the chip, which can be dragged to a new place.
 *
 * Setup asks two questions here (lib/setup/setup-store). The question names the side, the field is open with the
 * keyboard down while the side has nothing added, × takes the pick's writes back with no Undo, and the topic
 * pill and the sort menu are away. TabPages keeps the page from opening anything.
 */
export function WorldPages() {
    const { t } = useTranslation();
    const { pages, loaded, countries, tabs, muted } = useExplorePages();
    const countriesKey = countries.join(',');
    const listEndClearance = useListEndClearance();
    const [ownSide, setSide] = useState<ExploreSide>(() => sideOfPage(peekPendingPage('world') ?? 'world'));
    const setupStep = useSetupStep();
    const setupSide = (setupStep && SETUP_SIDE[setupStep]) || null;
    // In the same draw as the question, and it stays there afterwards.
    if (setupSide && setupSide !== ownSide) setSide(setupSide);
    const side = setupSide ?? ownSide;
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

    // Display sites show the display name (the publication's own under View original). Writes keep rawName.
    const view = useOriginalView();
    const rawNames = useMemo(() => pages.flatMap((p) => (p.kind === 'publication' ? [p.pub.rawName] : [])), [pages]);
    const publicationNameOf = usePublicationNames(rawNames, view);
    const places = useMemo(() => pages.flatMap((p) => (p.kind === 'place' ? [p.place] : [])), [pages]);
    const pageLabel = useCallback(
        (p: ExplorePage) => {
            if (p.kind === 'publication') return publicationNameOf(p.pub.rawName);
            if (p.kind === 'place') return placeName(p.place, places, t);
            return p.kind === 'world' ? t(PAGE_META.world.labelKey) : countryPillLabel(p.world.scope, appLanguage);
        },
        [t, publicationNameOf, appLanguage, places],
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
                      : { id: p.id, label: pageLabel(p), emoji: p.kind === 'world' ? '🌍' : undefined },
            ),
        [pages, pageLabel, twinName],
    );
    const sidePills: PagePill[] = useMemo(() => {
        const own = pills.filter((p) => sideOfPage(p.id) === side);
        return own.length || side === 'places' ? own : [{ id: NO_PUBLICATION_PAGE, label: '', hidden: true }];
    }, [pills, side]);

    // What the reader has added to this side. A country or region that came with a town does not count.
    const added = side === 'places' ? placesAdded(pages.map((p) => p.id)) : tabs.length;
    // The add field, in the switch's place: 'keys' from the add button, 'rest' as setup opens it, keyboard down.
    const [adding, setAdding] = useState<false | 'keys' | 'rest'>(false);
    // A late read can still add a tab under a field setup opened.
    const field = adding === 'rest' && added > 0 ? false : adding;
    const [resting, setResting] = useState(false);
    useEffect(() => {
        if (!resting) return undefined;
        const timer = setTimeout(() => setResting(false), REST_MS);
        return () => clearTimeout(timer);
    }, [resting]);
    const [tip, setTip] = useState<ExploreSide | null>(null);
    const tipped = useRef(new Set<ExploreSide>());
    const dropTip = useCallback(() => setTip(null), []);

    // Read by `closeAdd`, which must stay one function: TabPages calls it again each time it changes.
    const question = useRef({ side: setupSide, added });
    useLayoutEffect(() => {
        question.current = { side: setupSide, added };
    });
    // Before the tabs are read, an order saved here would be one without them.
    const openAdd = useCallback(() => {
        setTip(null);
        setAdding(loaded && 'keys');
    }, [loaded]);
    const closeAdd = useCallback((by?: 'back' | 'keyboard') => {
        const now = question.current;
        // With nothing added, Places goes back to its question's first look: the field stays, the keyboard goes.
        // Android's keyboard leaving does the same on both sides.
        if (now.side && now.added === 0 && (by === 'keyboard' || now.side === 'places')) {
            Keyboard.dismiss();
            return false;
        }
        setAdding(false);
        return true;
    }, []);
    const onPicked = () => {
        Keyboard.dismiss();
        setAdding(false);
        setResting(true);
        if (setupSide && added === 0 && !tipped.current.has(side)) {
            tipped.current.add(side);
            setTip(side);
        }
    };
    // A new question: its field stands open while nothing is added. After TabPages' own effects, which close
    // the last one.
    const arrived = useRef<SetupStep | null>(null);
    useEffect(() => {
        if (!loaded || arrived.current === setupStep) return;
        arrived.current = setupStep;
        setTip(null);
        if (setupStep) setAdding(setupSide && question.current.added === 0 ? 'rest' : false);
    }, [loaded, setupStep, setupSide]);

    const words = useHasWords();
    useSetupBright(!setupSide || !loaded || added > 0 || words ? null : side === 'places' ? (field ? 'field' : null) : field ? 'list' : 'page');

    const onRemovePage = useCallback(
        (id: PageId) => {
            const page = pages.find((p) => p.id === id);
            if (!page || page.kind === 'world') return;
            if (setupStep) return removeInSetup(page, pages, () => toastManager.showInfo(t('you.sources.saveError')));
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
        [pages, pageLabel, twinName, t, setupStep],
    );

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
            if (pageId === NO_PUBLICATION_PAGE) {
                // Before the tabs are read there is nothing to say about them.
                if (!loaded) return null;
                return <NoPublications bare={!!field} active={active} headerHeight={header.headerHeight} bottomClearance={listEndClearance} onActive={markActive} />;
            }
            const page = pages.find((p) => p.id === pageId);
            if (!page) return null;
            const sort = sortOf(page);
            const sortMenu = hasLatest(page) && !setupStep ? <PageSortChip value={chosenSort} onChange={setChosenSort} /> : undefined;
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
        [pages, loaded, listEndClearance, pageFacets, pick, pickName, reportFacets, language, countries, countriesKey, sortOf, latchCountryLatest, hasLatest, chosenSort, setupStep, field],
    );

    const activeFacets = activeId ? pageFacets[activeId] : undefined;
    const activePage = pages.find((p) => p.id === activeId);
    // A set pick keeps the pill (and its ✕) while the next page loads.
    // Latest takes no topic pick, so the pill hides there.
    const showPill =
        WORLD_TOPIC_PILL_ENABLED && !setupStep &&
        !!activePage && sortOf(activePage) !== 'latest' && activePage.kind !== 'place' &&
        online && !latched && topics.length > 0 && (!!pick || !!activeFacets?.some((f) => f.count > 0));

    return (
        <OriginalViewContext.Provider value={view}>
            <TabPages
                tab="world"
                trailing={<OriginalToggle compact style={styles.originalToggle} />}
                pages={sidePills}
                group={side}
                settled={loaded}
                onPick={dropTip}
                endClear={tip ? tipRoom(tip) : 0}
                renderPage={renderPage}
                top={
                    field ? (
                        <AddField key={side} side={side} autoFocus={field === 'keys'} added={added > 0} onClose={closeAdd} />
                    ) : (
                        <ExploreSides side={side} onSelect={openSide} onAdd={openAdd} dead={!!setupStep} />
                    )
                }
                removablePage={(id) => id !== 'world'}
                onRemovePage={onRemovePage}
                // Before the tabs are read, an order saved here would be one without them.
                onReorderPages={loaded && !setupStep ? (ids) => saveOrder(side, ids) : undefined}
                adding={
                    field
                        ? {
                              onClose: closeAdd,
                              list: (headerHeight) => (
                                  <AddList
                                      side={side}
                                      ids={pages.map((p) => p.id).filter((id) => sideOfPage(id) === side)}
                                      countries={countries}
                                      muted={muted}
                                      saveOrder={(ids) => saveOrder(side, ids)}
                                      headerHeight={headerHeight}
                                      onPicked={onPicked}
                                      onNothing={closeAdd}
                                  />
                              ),
                          }
                        : undefined
                }
                testID="world-pages"
            />
            {showPill ? <WorldTopicPill topics={topics} facets={activeFacets ?? []} pick={pick} onPick={setPick} /> : null}
            {tip ? <ExploreTip side={tip} /> : null}
            {resting ? <View style={styles.rest} onStartShouldSetResponder={() => true} testID="explore-add-rest" /> : null}
        </OriginalViewContext.Provider>
    );
}

const styles = StyleSheet.create({
    originalToggle: { marginEnd: 8 },
    // Over the header too: the add button is back under a second tap.
    rest: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, zIndex: 20, elevation: 20 },
});

export default WorldPages;
