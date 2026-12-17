import ExploreSetupSheet from '@/components/custom/explore/ExploreSetupSheet';
import { commitExploreDraft, type DraftPage, type ExploreCommitResult, type ExploreDraft } from '@/components/custom/explore/explore-setup-draft';
import PublicationArticleList from '@/components/custom/explore/PublicationArticleList';
import ScopeArticleList, { type ExploreWindowHours } from '@/components/custom/explore/ScopeArticleList';
import SubscribeAskSheet, { type SubscribeAsk } from '@/components/custom/explore/SubscribeAskSheet';
import { useExplorePages, type ExplorePage } from '@/components/custom/explore/use-explore-pages';
import { PAGE_META, alpha2OfPage, type PageId } from '@/components/custom/nav/page-registry';
import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import {
    followPublication,
    removeExplorePageWithUndo,
    unfollowPublication,
} from '@/components/custom/publication-preferences/follow-publication';
import { addWorldCountry, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { setWorldPageOrder } from '@/lib/navigation/page-order';
import { toastManager } from '@/lib/toast-manager';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArticleService } from '@/lib/article-service';
import { effectivePick, topicLabel } from '@/lib/explore/topic-filter';
import type { CanonicalTopic, CanonicalTopicFacet } from '@/lib/generated/graphql-types';
import { WORLD_TOPIC_PILL_ENABLED } from '@/lib/config/feature-gates';
import { displayPublicationName, usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { useIsOnline } from '@/lib/stores/network-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import WorldTopicPill from './WorldTopicPill';
import { countryPillLabel } from './world-arrange';

const DEFAULT_WINDOW: ExploreWindowHours = 24;

/**
 * The Explore tab: World, the country pages and one page per followed
 * publication, in the reader's order (`useExplorePages`). A World or country
 * page is a `ScopeArticleList` (server-paginated top headlines, nothing scored
 * or stored), always the last 24 hours; a publication page is its latest news
 * (`PublicationArticleList`). The title reads "Headlines" on World and country
 * pages, the publication's name on its page.
 *
 * The + chip opens the setup sheet (draft-only, written on Done); then one
 * subscribe question per newly followed publication. A long press on a chip
 * shows × on every chip but World; × removes with Undo.
 *
 * The search icon in the header opens the full-screen Search route, a root
 * push, so this tab stays mounted underneath and Cancel lands where it was.
 */
export function WorldPages() {
    const { t } = useTranslation();
    const { pages, loaded, countries, followed } = useExplorePages();
    const countriesKey = countries.join(',');
    const listEndClearance = useListEndClearance();
    const online = useIsOnline();
    const appLanguage = useAppLanguageStore((s) => s.appLanguage);
    const [setupOpen, setSetupOpen] = useState(false);
    // Mounted per open, so each open starts from the saved pages.
    const [setupKey, setSetupKey] = useState(0);
    // Done's writes, awaited once the sheet is gone.
    const commitRef = useRef<Promise<ExploreCommitResult> | null>(null);
    const [asks, setAsks] = useState<readonly SubscribeAsk[]>([]);
    const language = baseLang(appLanguage) ?? 'en';

    // Topic filter. The pick is tab-session state only: never stored, never in a URL, never logged.
    const [pick, setPick] = useState<string | null>(null);
    const [topics, setTopics] = useState<readonly CanonicalTopic[]>([]);
    const [pageFacets, setPageFacets] = useState<Readonly<Record<string, readonly CanonicalTopicFacet[]>>>({});
    const [activeId, setActiveId] = useState<string | null>(null);
    const [latched, setLatched] = useState(false);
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
    const pageLabel = useCallback(
        (p: ExplorePage) => (p.kind === 'publication' ? (displayNames[p.pub.rawName] ?? p.pub.rawName) : p.kind === 'world' ? t(PAGE_META.world.labelKey) : countryPillLabel(p.world.scope, appLanguage)),
        [t, displayNames, appLanguage],
    );
    const pills: PagePill[] = useMemo(
        () =>
            pages.map((p): PagePill =>
                p.kind === 'world'
                    ? { id: p.id, label: pageLabel(p) }
                    : p.kind === 'country'
                      ? { id: p.id, label: pageLabel(p), flagAlpha2: alpha2OfPage(p.id) ?? undefined }
                      : { id: p.id, label: pageLabel(p), icon: 'newspaper' },
            ),
        [pages, pageLabel],
    );
    const draftPages: DraftPage[] = useMemo(
        () =>
            pages.map((p): DraftPage =>
                p.kind === 'publication'
                    ? { kind: 'publication', id: p.id, label: pageLabel(p), pub: p.pub }
                    : p.kind === 'world'
                      ? { kind: 'world', id: 'world', label: pageLabel(p) }
                      : { kind: 'country', id: p.id, label: pageLabel(p), alpha2: alpha2OfPage(p.id) ?? '' },
            ),
        [pages, pageLabel],
    );

    const openSetup = useCallback(() => {
        setSetupKey((k) => k + 1);
        setSetupOpen(true);
    }, []);
    const onDone = useCallback((draft: ExploreDraft) => {
        commitRef.current = commitExploreDraft(draft, {
            removeCountry: removeWorldCountry,
            addCountry: addWorldCountry,
            follow: followPublication,
            unfollow: unfollowPublication,
            saveOrder: setWorldPageOrder,
        });
        setSetupOpen(false);
    }, []);
    // The sheet is gone: then the subscribe questions, or the failure toast (a Modal or toast raised while
    // the sheet still closes is lost on Android).
    const onSetupClosed = useCallback(() => {
        const commit = commitRef.current;
        commitRef.current = null;
        if (!commit) return;
        commit.then(
            (res) => {
                if (res.failed > 0) toastManager.showInfo(t('you.sources.saveError'));
                if (res.followed.length > 0) setAsks(res.followed.map((f) => ({ pub: f.pub, label: displayPublicationName(f.pub.rawName), pref: f.pref })));
            },
            (error) => logger.captureException(error, { tags: { component: 'WorldPages', method: 'commitExploreDraft' } }),
        );
    }, [t]);

    const onRemovePage = useCallback(
        (id: PageId) => {
            const page = pages.find((p) => p.id === id);
            if (!page || page.kind === 'world') return;
            const label = pageLabel(page);
            const removable =
                page.kind === 'publication'
                    ? { kind: 'publication' as const, id: page.id, pub: page.pub }
                    : { kind: 'country' as const, id: page.world.id, alpha2: alpha2OfPage(page.id) ?? '' };
            void removeExplorePageWithUndo(removable, label, t, { removeCountry: removeWorldCountry, addCountry: addWorldCountry });
        },
        [pages, pageLabel, t],
    );
    const title = useCallback(
        (id: PageId) => {
            const page = pages.find((p) => p.id === id);
            return page?.kind === 'publication' ? pageLabel(page) : t('sources.topHeadlines');
        },
        [pages, pageLabel, t],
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
            const page = pages.find((p) => p.id === pageId);
            if (!page) return null;
            if (page.kind === 'publication') {
                return (
                    <PublicationArticleList
                        // An app-language change is a fresh list.
                        key={`${page.pub.publisherId}:${language}`}
                        publisherId={page.pub.publisherId}
                        sourceNames={page.pub.sourceNames}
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
                    key={`${DEFAULT_WINDOW}:${topicId ?? ''}:${language}:${countriesKey}`}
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
        [pages, loaded, listEndClearance, pageFacets, pick, pickName, reportFacets, language, countries, countriesKey],
    );

    const activeFacets = activeId ? pageFacets[activeId] : undefined;
    // A set pick keeps the pill (and its ✕) while the next page loads.
    const showPill =
        WORLD_TOPIC_PILL_ENABLED && online && !latched && topics.length > 0 && (!!pick || !!activeFacets?.some((f) => f.count > 0));

    return (
        <>
            <TabPages
                tab="world"
                pages={pills}
                renderPage={renderPage}
                onSearch={openSearch}
                title={title}
                removablePage={(id) => id !== 'world'}
                onRemovePage={onRemovePage}
                onAddPages={openSetup}
                testID="world-pages"
            />
            {showPill ? <WorldTopicPill topics={topics} facets={activeFacets ?? []} pick={pick} onPick={setPick} /> : null}
            {setupKey > 0 ? (
                <ExploreSetupSheet
                    key={setupKey}
                    visible={setupOpen}
                    pages={draftPages}
                    placeCountries={countries}
                    followed={followed}
                    onDone={onDone}
                    onClose={() => setSetupOpen(false)}
                    onClosed={onSetupClosed}
                />
            ) : null}
            {asks.length > 0 ? <SubscribeAskSheet queue={asks} onDone={() => setAsks([])} /> : null}
        </>
    );
}

export default WorldPages;
