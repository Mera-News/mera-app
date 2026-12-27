// Page order. Only World (the Explore tab) is arranged (owner): its order is
// one `settings` row, `nav_order_world`, a JSON array of page ids, backed up as
// a preference. It holds country AND followed-publication (`pub:<id>`) ids;
// a pub id whose publication is no longer followed is dropped on read like any
// unknown id, so no migration. For you (`feed`), Stories, Library and Settings (`you`) have
// fixed pages in DEFAULT_PAGE_ORDER; any stored `nav_order_<tab>` row from an
// older build is never read again.
//
// Reading applies the stored order over the default list: unknown ids are
// dropped (a country page whose country left, an id from a newer build),
// missing ids go in where `placeTab` puts a new tab. So any stored value, including
// one restored from another build's backup, reads as a valid order and nothing
// ever needs migrating.
//
// Defaults live HERE, not in components/custom/nav/page-registry.ts: lib must
// not import components, and the registry imports these instead.
//
// Timing: hydrateAllStores() is fire-and-forget, so World could open on its
// default first page and then jump. The startup gate (app/logged-in/index.tsx)
// therefore awaits the memoised loadPageOrders(), the same promise the
// hydration entry uses, before it routes.
//
// setting-service is lazy-required: this module is read by the nav shell and
// its component suites, which must not load the SQLite singleton.

import { create } from 'zustand';
import logger from '@/lib/logger';

export type TabId = 'feed' | 'stories' | 'world' | 'library' | 'you';
export type StaticPageId =
  | 'feed'
  | 'stories'
  | 'saved'
  | 'checks'
  | 'stats'
  | 'profile'
  | 'settings'
  | 'notifications';
/** A country page in World. The suffix is ISO alpha-2 (`country:DE`). */
export type CountryPageId = `country:${string}`;
/** A followed publication's page in Explore (`pub:<newsPublisherId>`). */
export type PublicationPageId = `pub:${string}`;
export type PageId = StaticPageId | 'world' | CountryPageId | PublicationPageId;

export type StaticTabId = Exclude<TabId, 'world'>;

/** The fixed page order of every tab but World. World's pages are derived at
 *  run time (lib/explore/world-pages.ts), with `world` first. */
export const DEFAULT_PAGE_ORDER: Readonly<Record<StaticTabId, readonly StaticPageId[]>> = {
  feed: ['feed', 'profile'],
  stories: ['stories'],
  library: ['saved', 'checks', 'stats', 'notifications'],
  you: ['settings'],
};

/** The tab a page lives in, from DEFAULT_PAGE_ORDER (World and its country
 *  pages are `world`). For lib code that may not import the page registry. */
export function tabOfStaticPage(id: string): TabId {
  for (const tab of Object.keys(DEFAULT_PAGE_ORDER) as StaticTabId[]) {
    if ((DEFAULT_PAGE_ORDER[tab] as readonly string[]).includes(id)) return tab;
  }
  return 'world';
}

export const WORLD_ORDER_SETTING_KEY = 'nav_order_world';

/** A stored row as a list of ids, or null when absent or malformed. */
export function parsePageOrder(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    return null;
  }
}

/** `order` with a new Explore tab in it: the one rule for every way a tab is added. World is first, a
 *  country goes before its own first region or town, else after the last country; a region (`place:NL|utrecht|`)
 *  before its own first town, else after its country's other places; a town after its region and that region's
 *  towns, else after its country's places (with no such tab, after the last country); a publication after the last publication or at the end. No tab already there moves. */
export function placeTab(order: readonly string[], id: string): string[] {
  if (order.includes(id)) return [...order];
  const last = (prefix: string) => order.map((other) => other.startsWith(prefix)).lastIndexOf(true);
  /** The place after the tab at `i` and the regions and towns right behind it. */
  const after = (i: number, places: string) => {
    let at = i + 1;
    while (order[at]?.startsWith(places)) at += 1;
    return at;
  };
  const country = last('country:');
  let at: number;
  if (id === 'world') at = 0;
  else if (id.startsWith('country:')) {
    const town = order.findIndex((other) => other.startsWith(`place:${id.slice('country:'.length)}|`));
    if (town >= 0) at = town;
    else at = country < 0 ? order.indexOf('world') + 1 : after(country, `place:${order[country].slice('country:'.length)}|`);
  } else if (id.startsWith('place:')) {
    const code = id.slice('place:'.length, id.indexOf('|'));
    const area = id.slice(0, id.lastIndexOf('|') + 1);
    const own = order.indexOf(`country:${code}`);
    const region = order.indexOf(area);
    const town = id === area ? order.findIndex((other) => other.startsWith(area)) : -1;
    if (town >= 0) at = town;
    else if (region >= 0) at = after(region, area);
    else at = own < 0 ? after(country < 0 ? order.indexOf('world') : country, 'place:') : after(own, `place:${code}|`);
  } else at = (last('pub:') + 1) || order.length;
  return [...order.slice(0, at), id, ...order.slice(at)];
}

/** Explore's two sides, each with its own row of tabs. The one stored order holds both. */
export type ExploreSide = 'places' | 'publications';

/** The Publications side's first page: every publication's news together. Never stored in the order. */
export const ALL_PUBLICATIONS_PAGE = 'pub:all' satisfies PublicationPageId;

export function sideOfPage(id: string): ExploreSide {
  return id.startsWith('pub:') ? 'publications' : 'places';
}

/** The order to store once one side's tabs are `ids`: the other side's keep theirs. */
export function withSideOrder(stored: readonly string[] | null, side: ExploreSide, ids: readonly string[]): string[] {
  const own = ids.filter((id) => id !== ALL_PUBLICATIONS_PAGE);
  const other = (stored ?? []).filter((id) => sideOfPage(id) !== side);
  return side === 'places' ? [...own, ...other] : [...other, ...own];
}

/** `ids` with the stored town tabs they lack, each after the page it followed: with town tabs off the
 *  screen has none, and a saved order must not forget where they were. */
export function withStoredTowns(stored: readonly string[], ids: readonly string[]): string[] {
  const out = [...ids];
  stored.forEach((id, i) => {
    if (!id.startsWith('place:') || out.includes(id)) return;
    const before = stored.slice(0, i).reverse().find((other) => out.includes(other));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

/** Move the item at `from` to position `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return [...list];
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
  return out;
}

/** Stored order over the defaults: unknown ids dropped, duplicates dropped,
 *  missing ids placed by `placeTab`, in default order. */
export function applyPageOrder<T extends string>(
  stored: readonly string[] | null | undefined,
  defaults: readonly T[],
): T[] {
  const known = new Set<string>(defaults);
  const kept = [...new Set(stored ?? [])].filter((id) => known.has(id));
  return defaults.reduce<string[]>(placeTab, kept) as T[];
}

interface PageOrderState {
  /** World's raw stored row. Read through `applyPageOrder`. */
  stored: readonly string[] | null;
  hydrated: boolean;
}

export const usePageOrderStore = create<PageOrderState>()(() => ({
  stored: null,
  hydrated: false,
}));

function settings(): typeof import('@/lib/database/services/setting-service') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/database/services/setting-service');
}

let loadPromise: Promise<void> | null = null;
/** Bumped by reset, so a load started for the previous account never writes
 *  into the store after the switch. */
let generation = 0;

/** Read World's row once. Memoised; never rejects. */
export function loadPageOrders(): Promise<void> {
  if (loadPromise) return loadPromise;
  const started = generation;
  loadPromise = (async () => {
    try {
      const row = await settings().getSetting(WORLD_ORDER_SETTING_KEY);
      if (started !== generation) return;
      usePageOrderStore.setState({ stored: parsePageOrder(row), hydrated: true });
    } catch (err) {
      logger.captureException(err, { tags: { module: 'page-order', method: 'loadPageOrders' } });
      if (started === generation) usePageOrderStore.setState({ hydrated: true });
    }
  })();
  return loadPromise;
}

/** Save World's order (a tab added in Explore, a dragged tab, a chip's ×). Optimistic: the store
 *  updates at once and the row is written in the background. */
export function setWorldPageOrder(ids: readonly string[]): void {
  const next = [...new Set(ids)];
  usePageOrderStore.setState({ stored: next });
  settings()
    .setSetting(WORLD_ORDER_SETTING_KEY, JSON.stringify(next))
    // The type alone: the database's own words can quote the row, and it holds town ids.
    .catch((err: unknown) =>
      logger.captureException(new Error(`page order not saved (${(err as Error)?.name})`), {
        tags: { module: 'page-order', method: 'setWorldPageOrder' },
      }),
    );
}

/** Account switch: the settings rows go with the database, so the memory copy
 *  and the memoised load must go too. Called from clearAllStores(). */
export function resetPageOrders(): void {
  generation += 1;
  loadPromise = null;
  usePageOrderStore.setState({ stored: null, hydrated: false });
}

/** The fixed pages of a tab other than World (`useWorldPages()` there). */
export function usePageOrder(tab: StaticTabId): readonly StaticPageId[] {
  return DEFAULT_PAGE_ORDER[tab];
}
