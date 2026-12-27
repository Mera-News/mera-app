// Page order: the pure merge, the `nav_order_*` rows, and the memoised World
// load with its reset guard. Replaces lib/navigation/__tests__/page-order.test.ts
// (which mocked setting-service).
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  DEFAULT_PAGE_ORDER,
  applyPageOrder,
  loadPageOrders,
  parsePageOrder,
  placeTab,
  resetPageOrders,
  setWorldPageOrder,
  usePageOrderStore,
} from '@/lib/navigation/page-order';
import { countSettingReads, failSettingRead, holdNextSettingResult, persisted, restoreFaults } from './support';

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
  },
}));

const WORLD = 'nav_order_world';

beforeEach(() => resetPageOrders());
afterEach(() => restoreFaults());

describe('applyPageOrder against DEFAULT_PAGE_ORDER', () => {
  const library = DEFAULT_PAGE_ORDER.library;

  it('returns the defaults when nothing is stored', () => {
    expect(applyPageOrder(null, library)).toEqual(['saved', 'checks', 'stats', 'notifications']);
    expect(applyPageOrder(undefined, library)).toEqual(['saved', 'checks', 'stats', 'notifications']);
  });

  it('applies a stored order', () => {
    expect(applyPageOrder(['stats', 'checks', 'saved'], library)).toEqual(['stats', 'checks', 'saved', 'notifications']);
  });

  it('drops unknown ids and appends missing ones in default order', () => {
    // `visited` (History) left the pills: an old order naming it drops it.
    expect(applyPageOrder(['visited', 'country:DE', 'gone', 'saved'], library)).toEqual(['saved', 'checks', 'stats', 'notifications']);
  });

  it('appends a page added since an old order was saved', () => {
    expect(applyPageOrder(['saved', 'checks'], library)).toEqual(['saved', 'checks', 'stats', 'notifications']);
  });

  it('drops duplicates', () => {
    expect(applyPageOrder(['checks', 'checks', 'saved'], library)).toEqual(['checks', 'saved', 'stats', 'notifications']);
  });

  it('an empty stored list reads as the defaults', () => {
    expect(applyPageOrder([], DEFAULT_PAGE_ORDER.feed)).toEqual(['feed', 'profile']);
  });

  it.each(['feed', 'stories', 'library', 'you'] as const)('a seeded nav_order_%s row reads through parsePageOrder and applyPageOrder', async (tab) => {
    const defaults = DEFAULT_PAGE_ORDER[tab];
    const reversed = [...defaults].reverse();
    await setSetting(`nav_order_${tab}`, JSON.stringify([...reversed, 'country:DE']));
    const order = applyPageOrder(parsePageOrder(await getSetting(`nav_order_${tab}`)), defaults);
    expect(order).toEqual(reversed);
  });
});

// Explore's order: World, countries, each region after its country, each town after its region, publications; oldest first in a kind.
describe('placeTab', () => {
  const AMS = 'place:NL|north holland|amsterdam';
  const UTR = 'place:NL|utrecht|utrecht';
  const COMO = 'place:IT|lombardy|como';
  const NH = 'place:NL|north holland|';
  const UTRECHT = 'place:NL|utrecht|';
  const HAARLEM = 'place:NL|north holland|haarlem';
  it.each([
    ['a country after the last one and its towns', ['world', 'country:NL', AMS, 'pub:a'], 'country:DE', ['world', 'country:NL', AMS, 'country:DE', 'pub:a']],
    ['the first country after World', ['world', 'pub:a'], 'country:DE', ['world', 'country:DE', 'pub:a']],
    ['a country with no World', ['pub:a'], 'country:DE', ['country:DE', 'pub:a']],
    ['a country before a town that has no country tab', ['world', AMS], 'country:NL', ['world', 'country:NL', AMS]],
    ['a country back before its own towns, not after the last country', ['world', AMS, UTR, 'country:IT', COMO], 'country:NL', ['world', 'country:NL', AMS, UTR, 'country:IT', COMO]],
    ['a town after its country and that country’s towns', ['world', 'country:NL', AMS, 'country:DE'], UTR, ['world', 'country:NL', AMS, UTR, 'country:DE']],
    ['a town with no country tab after the last country and the towns there', ['world', 'country:NL', AMS, 'pub:a'], COMO, ['world', 'country:NL', AMS, COMO, 'pub:a']],
    ['a town with no country at all after World', ['world', 'pub:a'], COMO, ['world', COMO, 'pub:a']],
    ['a publication after the last one', ['world', 'pub:a', 'country:NL'], 'pub:b', ['world', 'pub:a', 'pub:b', 'country:NL']],
    ['the first publication at the end', ['world', 'country:NL', AMS], 'pub:a', ['world', 'country:NL', AMS, 'pub:a']],
    ['World at the front', ['country:NL'], 'world', ['world', 'country:NL']],
    ['a region before its own first town', ['world', 'country:NL', UTR, AMS, 'pub:a'], NH, ['world', 'country:NL', UTR, NH, AMS, 'pub:a']],
    ['a region with no town after its country and the places there', ['world', 'country:NL', NH, AMS, 'country:DE'], UTRECHT, ['world', 'country:NL', NH, AMS, UTRECHT, 'country:DE']],
    ['a town after its region and that region’s towns', ['world', 'country:NL', NH, AMS, UTRECHT, UTR], HAARLEM, ['world', 'country:NL', NH, AMS, HAARLEM, UTRECHT, UTR]],
    ['a town after its region wherever that was moved', ['world', NH, 'country:NL', 'pub:a'], AMS, ['world', NH, AMS, 'country:NL', 'pub:a']],
    ['a country back before its own regions', ['world', NH, AMS], 'country:NL', ['world', 'country:NL', NH, AMS]],
    ['a tab already there stays', ['pub:a', 'country:NL', 'world'], 'country:NL', ['pub:a', 'country:NL', 'world']],
    ['mixed kinds stay as they are', ['pub:a', 'country:NL', 'pub:b', 'world'], 'country:DE', ['pub:a', 'country:NL', 'country:DE', 'pub:b', 'world']],
  ])('%s', (_name, order, id, want) => {
    const before = [...order];
    expect(placeTab(order, id)).toEqual(want);
    expect(order).toEqual(before);
  });

  it('tabs with no stored place join an older order where their kind is', () => {
    expect(applyPageOrder(['country:FR', 'country:NL', 'world'], ['world', 'country:NL', 'country:FR', 'country:DE', AMS, 'pub:a']))
      .toEqual(['country:FR', 'country:NL', AMS, 'country:DE', 'world', 'pub:a']);
  });
});

describe('parsePageOrder', () => {
  it.each([null, undefined, '', 'not json', '{"a":1}', '42'])('reads %p as no order', (raw) => {
    expect(parsePageOrder(raw)).toBeNull();
  });

  it('keeps only string members', () => {
    expect(parsePageOrder('["feed", 3, null, "stories"]')).toEqual(['feed', 'stories']);
  });
});

describe('loadPageOrders', () => {
  it("loads World's row once, however often it is asked, and reads no other nav row", async () => {
    await setSetting(WORLD, '["country:DE","world"]');
    await setSetting('nav_order_you', '["settings","profile"]');
    const worldReads = countSettingReads(WORLD);
    const youReads = countSettingReads('nav_order_you');

    const first = loadPageOrders();
    expect(loadPageOrders()).toBe(first);
    await Promise.all([first, loadPageOrders()]);
    await loadPageOrders();

    expect(worldReads()).toBe(1);
    expect(youReads()).toBe(0);
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: true, stored: ['country:DE', 'world'] });
  });

  it('with no row it hydrates to no stored order', async () => {
    await loadPageOrders();
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: true, stored: null });
  });

  it('marks hydrated even when the read fails, and does not reject', async () => {
    failSettingRead(WORLD);
    await expect(loadPageOrders()).resolves.toBeUndefined();
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: true, stored: null });
  });
});

describe('setWorldPageOrder', () => {
  it('updates the store at once (deduped), persists the row, and survives a reset and reload', async () => {
    setWorldPageOrder(['country:DE', 'world', 'country:DE']);
    expect(usePageOrderStore.getState().stored).toEqual(['country:DE', 'world']);
    expect(await persisted(WORLD)).toBe('["country:DE","world"]');

    resetPageOrders();
    expect(usePageOrderStore.getState().stored).toBeNull();
    await loadPageOrders();
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: true, stored: ['country:DE', 'world'] });
  });
});

describe('resetPageOrders', () => {
  it('clears the in-memory order and the memo, so the next load reads the row again', async () => {
    await setSetting(WORLD, '["world"]');
    const reads = countSettingReads(WORLD);
    const first = loadPageOrders();
    await first;
    expect(usePageOrderStore.getState().stored).toEqual(['world']);

    resetPageOrders();
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: false, stored: null });

    await setSetting(WORLD, '["country:FR","world"]'); // setSetting reads the key too
    const before = reads();
    await loadPageOrders();
    expect(reads() - before).toBe(1);
    expect(usePageOrderStore.getState().stored).toEqual(['country:FR', 'world']);
  });

  it('a load started before a reset never writes the old account into the store', async () => {
    await setSetting(WORLD, '["country:DE","world"]');
    const held = holdNextSettingResult(WORLD);

    const stale = loadPageOrders();
    resetPageOrders();
    held.release();
    await stale;
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: false, stored: null });

    // The reset also dropped the memo: a new load is a new read and does land.
    await loadPageOrders();
    expect(usePageOrderStore.getState()).toMatchObject({ hydrated: true, stored: ['country:DE', 'world'] });
  });
});
