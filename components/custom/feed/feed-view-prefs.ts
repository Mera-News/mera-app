// The Feed's reading preferences, kept on this phone (settings rows):
//   feed_minimap  'true' | absent             For you > Profile > Feed minimap
//   feed_show     'all' | 'picks'             the Feed bar's Show chip.
//                 'unread' and 'discarded' are never
//                 written: they last until the next cold launch, which opens
//                 on All (owner, R7).
//   feed_algo     JSON FeedAlgoPrefs           For you > Profile, automatic insert
//                 (parsed per field by the client's parseFeedAlgo; its DB
//                 sweep reads the same row itself).
//
// None is a counter (invariant 9). All are backed up with the other
// preferences. `loadFeedViewPrefs` is awaited by the startup gate beside the
// page orders, so the Feed never opens on All and then jumps to Mera's
// picks. `resetFeedViewPrefs` runs in clearAllStores: the database reset
// takes the rows, not this memory.

import type { FeedShow, FeedShowCount } from '@/components/custom/feed/not-read-tail';
import {
  FEED_ALGO_DEFAULTS,
  FEED_ALGO_SETTING_KEY,
  parseFeedAlgo,
  type FeedAlgoPrefs,
} from '@/lib/feed-ordering/feed-algo';
import logger from '@/lib/logger';
import { create } from 'zustand';

export type { FeedShow };

const FEED_MINIMAP_SETTING_KEY = 'feed_minimap';
const FEED_SHOW_SETTING_KEY = 'feed_show';

interface FeedViewPrefsState {
  minimap: boolean;
  show: FeedShow;
  algo: FeedAlgoPrefs;
}

const DEFAULTS: FeedViewPrefsState = { minimap: false, show: 'all', algo: FEED_ALGO_DEFAULTS };

/** Each Show option's name. */
export const FEED_SHOW_LABEL_KEY = {
  all: 'feed.show.all',
  picks: 'feed.show.picks',
  unread: 'feed.show.unread',
  discarded: 'feed.show.discarded',
} as const satisfies Record<FeedShow, string>;

export const useFeedViewPrefs = create<FeedViewPrefsState>()(() => DEFAULTS);

export const useFeedMinimap = (): boolean => useFeedViewPrefs((s) => s.minimap);
export const useFeedShow = (): FeedShow => useFeedViewPrefs((s) => s.show);
export const useFeedAlgo = (): FeedAlgoPrefs => useFeedViewPrefs((s) => s.algo);

/** Each Show option's card count, published by the mounted Feed list
 *  for the Show chip (null while it is not mounted). Never `discarded`:
 *  discarded stories show only at the end of the Feed, never as a Show option.
 *  Never stored. */
export type FeedShowCounts = Partial<Record<FeedShow, FeedShowCount>>;
export const useFeedShowCountsStore = create<{ counts: FeedShowCounts | null }>()(() => ({
  counts: null,
}));
export const useFeedShowCounts = (): FeedShowCounts | null => useFeedShowCountsStore((s) => s.counts);

export function setFeedShowCounts(counts: FeedShowCounts | null): void {
  useFeedShowCountsStore.setState({ counts });
}

/** Only 'picks' is kept across launches; anything else opens on All. */
export function parseFeedShow(raw: string | null | undefined): FeedShow {
  return raw === 'picks' ? 'picks' : 'all';
}

function settings(): typeof import('@/lib/database/services/setting-service') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/database/services/setting-service');
}

let loadPromise: Promise<void> | null = null;
/** Bumped by reset, so a load for the previous account never lands after it. */
let generation = 0;

/** Read the rows once. Memoised; never rejects. */
export function loadFeedViewPrefs(): Promise<void> {
  if (loadPromise) return loadPromise;
  const started = generation;
  loadPromise = (async () => {
    try {
      const { getSetting } = settings();
      const [minimap, show, algo] = await Promise.all([
        getSetting(FEED_MINIMAP_SETTING_KEY),
        getSetting(FEED_SHOW_SETTING_KEY),
        getSetting(FEED_ALGO_SETTING_KEY),
      ]);
      if (started !== generation) return;
      useFeedViewPrefs.setState({
        minimap: minimap === 'true',
        show: parseFeedShow(show),
        algo: parseFeedAlgo(algo),
      });
    } catch (err) {
      logger.captureException(err, { tags: { module: 'feed-view-prefs', method: 'load' } });
    }
  })();
  return loadPromise;
}

function write(key: string, value: string): void {
  void settings()
    .setSetting(key, value)
    .catch((err: unknown) => logger.captureException(err, { tags: { module: 'feed-view-prefs', key } }));
}

/** The Show choice. 'unread' and 'discarded' are written as 'all', so a
 *  cold launch opens on All while 'picks' survives it. */
export function setFeedShow(show: FeedShow): void {
  useFeedViewPrefs.setState({ show });
  write(FEED_SHOW_SETTING_KEY, show === 'picks' ? 'picks' : 'all');
}

/** For you > Profile > Feed minimap. */
export function setFeedMinimap(on: boolean): void {
  useFeedViewPrefs.setState({ minimap: on });
  write(FEED_MINIMAP_SETTING_KEY, on ? 'true' : 'false');
}

/** For you > Profile: merge one or more choices and write the whole row. */
export function setFeedAlgo(patch: Partial<FeedAlgoPrefs>): void {
  const algo = { ...useFeedViewPrefs.getState().algo, ...patch };
  useFeedViewPrefs.setState({ algo });
  write(FEED_ALGO_SETTING_KEY, JSON.stringify(algo));
}

export function resetFeedViewPrefs(): void {
  generation += 1;
  loadPromise = null;
  useFeedViewPrefs.setState(DEFAULTS);
}
