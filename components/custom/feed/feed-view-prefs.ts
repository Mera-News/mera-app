// The Feed's reading preferences, kept on this phone (settings rows):
//   feed_minimap  'true' | absent             For you > Profile > Feed minimap
//   feed_algo     JSON FeedAlgoPrefs           For you > Profile, automatic insert
//                 (parsed per field by the client's parseFeedAlgo; its DB
//                 sweep reads the same row itself).
// An older build kept a Feed filter in `feed_show`. The row stays where it is
// and travels in backups; nothing reads or writes it.
//
// None is a counter (invariant 9). All are backed up with the other
// preferences. `loadFeedViewPrefs` is awaited by the startup gate beside the
// page orders. `resetFeedViewPrefs` runs in clearAllStores: the database reset
// takes the rows, not this memory.

import {
  FEED_ALGO_DEFAULTS,
  FEED_ALGO_SETTING_KEY,
  parseFeedAlgo,
  type FeedAlgoPrefs,
} from '@/lib/feed-ordering/feed-algo';
import logger from '@/lib/logger';
import { create } from 'zustand';

const FEED_MINIMAP_SETTING_KEY = 'feed_minimap';

interface FeedViewPrefsState {
  minimap: boolean;
  algo: FeedAlgoPrefs;
}

const DEFAULTS: FeedViewPrefsState = { minimap: false, algo: FEED_ALGO_DEFAULTS };

export const useFeedViewPrefs = create<FeedViewPrefsState>()(() => DEFAULTS);

export const useFeedMinimap = (): boolean => useFeedViewPrefs((s) => s.minimap);
export const useFeedAlgo = (): FeedAlgoPrefs => useFeedViewPrefs((s) => s.algo);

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
      const [minimap, algo] = await Promise.all([
        getSetting(FEED_MINIMAP_SETTING_KEY),
        getSetting(FEED_ALGO_SETTING_KEY),
      ]);
      if (started !== generation) return;
      useFeedViewPrefs.setState({
        minimap: minimap === 'true',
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
