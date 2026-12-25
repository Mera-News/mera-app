// The five-tab shell's page table (For you, Stories, Explore, Library,
// Settings; ids feed, stories, world, library, you): which tab each page lives in, its pill
// label and what the ? beside its title explains.
//
// RN-free and i18n-free on purpose: the Mera button, the startup gate and
// several stores read it, and none of them may pull a component graph (or the
// SQLite singleton) into their suites. Labels are i18n KEYS, resolved by the
// caller.
//
// Ids and default orders live in lib/navigation/page-order.ts (lib must not
// import components); this file re-exports them so shell code has one import.
//
// Page ids are stable strings used everywhere (order rows, hints, focus):
// feed, stories, world, country:<ALPHA2>, pub:<newsPublisherId>, saved, checks,
// stats, profile (shown as About you), config, settings, notifications. A country page id is ALWAYS alpha-2; the explore
// scope ids stay `country:<ALPHA3>` and only lib/explore/world-pages.ts
// converts between the two.

import type { ParseKeys } from 'i18next';

import type { ChapterId } from '@/lib/tutorials/types';

import {
  DEFAULT_PAGE_ORDER,
  type CountryPageId,
  type PageId,
  type PublicationPageId,
  type StaticPageId,
  type TabId,
} from '@/lib/navigation/page-order';

export { DEFAULT_PAGE_ORDER };
export type { CountryPageId, PageId, PublicationPageId, TabId };

/**
 * Space between the tab header's bottom and a tab page's first content: every
 * tab list pads `headerHeight + PAGE_CONTENT_GAP` (the board's `.body`
 * padding-top). With the segmented header ending at safe-area +56 (its row is
 * the 46pt track) the first content sits at safe-area +70.
 */
export const PAGE_CONTENT_GAP = 14;

/** A tab page's side inset, LEFT AND RIGHT alike: the board's `.body`
 *  padding (14). Every element in a page's column shares these edges. */
export const PAGE_SIDE_INSET = 14;

/** The space under a page's title row before its first content: the board's
 *  `.body` gap (10). */
export const PAGE_TITLE_GAP = 10;

/** Bottom-tab order, the same for every reader. */
export const TAB_ORDER: readonly TabId[] = ['feed', 'stories', 'world', 'library', 'you'];

/** A key of the app's typed dictionary (typed off en.json), so pages can
 *  `t(meta.labelKey)` with no cast. */
export type I18nKey = ParseKeys;

/** Every page id that is not a country or publication page. */
export type FixedPageId = StaticPageId | 'world';

export interface PageExplainer {
  readonly titleKey: I18nKey;
  readonly paragraphKeys: readonly I18nKey[];
  /** The tutorial chapter Learn more opens (`openTutorial`). Absent: the card
   *  has no Learn more (no chapter covers the page, e.g. the inbox). */
  readonly chapter?: ChapterId;
  /** The card in that chapter; absent: its first. */
  readonly slide?: string;
  /** Ends the card with a link to the public list of every source Mera reads. */
  readonly sourcesLink?: boolean;
}

export interface PageMeta {
  readonly tab: TabId;
  /** i18n key of the pill label. Country pages are labelled by country name. */
  readonly labelKey: I18nKey;
  /** Never unmounted by the pager window. Feed only: its reading session
   *  (pinned prefix, partition snapshot, row session) lives in the screen. */
  readonly keepMounted: boolean;
  /** What the ? at the end of the tab header opens while this page is
   *  active. Null: no ? (Library and You, owner: their pages name
   *  themselves on the track). */
  readonly explainer: PageExplainer | null;
}

export const PAGE_META: Readonly<Record<FixedPageId, PageMeta>> = {
  feed: {
    tab: 'feed',
    labelKey: 'tabs.deck',
    keepMounted: true,
    explainer: {
      titleKey: 'feed.forYouTitle',
      paragraphKeys: ['explainer.feed.p1', 'explainer.feed.p2', 'tabExplainer.feed.privacy'],
      chapter: 'feed',
      sourcesLink: true,
    },
  },
  stories: {
    tab: 'stories',
    labelKey: 'nav.page.stories',
    keepMounted: false,
    explainer: {
      titleKey: 'trackedStories.title',
      paragraphKeys: ['explainer.stories.p1', 'explainer.stories.p2', 'tabExplainer.stories.privacy'],
      chapter: 'following',
    },
  },
  world: {
    tab: 'world',
    labelKey: 'tabs.world',
    keepMounted: false,
    explainer: {
      titleKey: 'sources.topHeadlines',
      // 'world.explainer.window' (the time switch) is out while WorldPages' window chip is
      // commented out; put it back with the chip.
      // One paragraph for World and every country page: the shown publication and the order
      // depend on the reader's language and the reading score, so no formula is spelled out.
      paragraphKeys: ['world.explainer.justMath'],
      chapter: 'explore',
      sourcesLink: true,
    },
  },
  saved: { tab: 'library', labelKey: 'nav.page.saved', keepMounted: false, explainer: null },
  checks: { tab: 'library', labelKey: 'factCheck.dashboard.listTitle', keepMounted: false, explainer: null },
  // The pill reads Activity; the id stays `stats`.
  stats: { tab: 'library', labelKey: 'nav.page.stats', keepMounted: false, explainer: null },
  // The pill reads About you; the id stays `profile` for old links and stored spots.
  profile: { tab: 'feed', labelKey: 'nav.page.aboutYou', keepMounted: false, explainer: null },
  config: { tab: 'feed', labelKey: 'nav.page.config', keepMounted: false, explainer: null },
  settings: { tab: 'you', labelKey: 'tabs.settings', keepMounted: false, explainer: null },
  // The inbox (NotificationsScreen embedded), Library's last page. Not
  // `settings:notifications`, the notification SETTINGS screen pushed in the
  // Settings (`you`) stack, which stays there.
  notifications: {
    tab: 'library',
    labelKey: 'nav.page.inbox',
    keepMounted: false,
    // What lands in the inbox, from the producers' truth; no chapter covers it.
    explainer: { titleKey: 'notificationCenter.help.title', paragraphKeys: ['notificationCenter.help.body'] },
  },
};

/** A country page: World's shape and World's explainer. */
const COUNTRY_PAGE_META: PageMeta = PAGE_META.world;

/** Tab-bar labels (also the cross-tab edge label). The Explore tab keeps the
 *  id `world`; `tabs.world` stays "World" for the World page and chip. */
export const TAB_LABEL_KEYS: Readonly<Record<TabId, I18nKey>> = {
  feed: 'feed.forYouTitle',
  stories: 'nav.page.stories',
  world: 'tabs.exploreTitle',
  library: 'tabs.library',
  you: 'tabs.settings',
};

const COUNTRY_PREFIX = 'country:';

export function isCountryPage(id: string): id is CountryPageId {
  return id.startsWith(COUNTRY_PREFIX) && id.length > COUNTRY_PREFIX.length;
}

/** `country:DE` from `de` or `DE`. */
export function countryPageId(alpha2: string): CountryPageId {
  return `${COUNTRY_PREFIX}${alpha2.toUpperCase()}`;
}

/** `DE` from `country:DE`, or null for any other page. */
export function alpha2OfPage(id: string): string | null {
  return isCountryPage(id) ? id.slice(COUNTRY_PREFIX.length) : null;
}

const PUB_PREFIX = 'pub:';

/** A followed publication's Explore page. */
export function isPublicationPage(id: string): id is PublicationPageId {
  return id.startsWith(PUB_PREFIX) && id.length > PUB_PREFIX.length;
}

export function publicationPageId(newsPublisherId: string): PublicationPageId {
  return `${PUB_PREFIX}${newsPublisherId}`;
}

/** The publisher id of a `pub:` page, or null for any other page. */
export function publisherIdOfPage(id: string): string | null {
  return isPublicationPage(id) ? id.slice(PUB_PREFIX.length) : null;
}

const PLACE_PREFIX = 'place:';

/** A town's Explore page (`explorePlaceId`). lib/navigation's PageId does not name it: cast to it. */
export function isPlacePage(id: string): boolean {
  return id.startsWith(PLACE_PREFIX);
}

/** A page id for testIDs and logs: a town is named in neither, only its position. */
export function pageTag(id: string, position: number): string {
  return isPlacePage(id) ? `place-${position}` : id;
}

/** Meta for a page; a country, town or publication page has World's shape and explainer. */
export function pageMeta(id: PageId): PageMeta {
  return isCountryPage(id) || isPublicationPage(id) || isPlacePage(id) ? COUNTRY_PAGE_META : PAGE_META[id as FixedPageId];
}

export function tabOfPage(id: PageId): TabId {
  return pageMeta(id).tab;
}

/**
 * What the reader is looking at, for the Mera button (hint pool, chat
 * context, visibility) and the jump-origin Back. A superset of PageId: the
 * pushed screens inside a tab's stack, and Search (a root push).
 */
export type SurfaceId =
  | PageId
  | `interest:${string}`
  | 'facts'
  | 'sources'
  | 'activity'
  | 'mera-protocol'
  | (typeof LIBRARY_SCREENS)[number]
  | 'settings:display'
  | 'settings:browser'
  | 'settings:page-languages'
  | 'settings:mera-protocol'
  | 'settings:notifications'
  | 'settings:app-lock'
  | 'settings:data'
  | 'settings:backup'
  | 'search'
  | 'article';

/** Profile's screens, pushed in the For you (`feed`) stack. */
const FEED_STACK_SURFACES: ReadonlySet<string> = new Set(['facts', 'sources', 'activity', 'mera-protocol']);

const YOU_STACK_SURFACES: ReadonlySet<string> = new Set([
  'settings:display',
  'settings:browser',
  'settings:page-languages',
  'settings:mera-protocol',
  'settings:notifications',
  'settings:app-lock',
  'settings:data',
  'settings:backup',
]);

/** The screens pushed in the Library stack (`app_container/library/<screen>`),
 *  each its own surface: History, the Activity page's detail screens and Saved's
 *  Archive. */
export const LIBRARY_SCREENS = ['history', 'where-you-read', 'languages', 'reading-log', 'freshness', 'archive'] as const;
/** What `openLibraryScreen` opens: every one but Archive, which Saved pushes itself. */
export type LibraryScreen = Exclude<(typeof LIBRARY_SCREENS)[number], 'archive'>;
const LIBRARY_STACK_SURFACES: ReadonlySet<string> = new Set(LIBRARY_SCREENS);

/** The tab a surface lives in, or null for a root push (Search, an article). */
export function tabForSurface(surface: SurfaceId): TabId | null {
  if (surface === 'search' || surface === 'article') return null;
  if (surface.startsWith('interest:') || FEED_STACK_SURFACES.has(surface)) return 'feed';
  if (YOU_STACK_SURFACES.has(surface)) return 'you';
  if (LIBRARY_STACK_SURFACES.has(surface)) return 'library';
  return tabOfPage(surface as PageId);
}

/** The route of a tab's root. */
export function tabRoute(tab: TabId): `/logged-in/app_container/${TabId}` {
  return `/logged-in/app_container/${tab}`;
}
