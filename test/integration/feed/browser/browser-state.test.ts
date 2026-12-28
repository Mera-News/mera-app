// The keep rule over the real settings rows: a starred site keeps its data, any other visited site
// keeps it 7 days after its last visit, and nothing is reconciled before the starred set has loaded.
import { renderHook, waitFor } from '@testing-library/react-native';
import { capabilities, isBrowserAvailable, sweep, wipeSite } from 'mera-news-browser';
import * as settingService from '@/lib/database/services/setting-service';
import {
  BROWSER_SITE_VISITS_KEY,
  chooseContainer,
  dropVisit,
  forgetSite,
  listBrowserSites,
  loadSiteModes,
  reconcileKept,
  resetSiteVisits,
  resetSweepForTest,
  saveResume,
  saveSiteMode,
  settleOnClose,
  sweepOnBoot,
} from '@/lib/browser/browser-state';
import { BROWSER_KEPT_SITES_KEY } from '@/lib/browser/site-keep';
import { useStarredPublicationsSync } from '@/components/custom/cards/use-starred-publications-sync';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';

jest.mock('@/lib/user-context/user-geo-language-context', () => ({ useUserGeoLanguageContext: jest.fn() }));

const { getSetting, setSetting } = settingService;
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const row = async (key: string) => JSON.parse((await getSetting(key)) || '{}');
const kept = () => row(BROWSER_KEPT_SITES_KEY);
const visits = () => row(BROWSER_SITE_VISITS_KEY);
const starred = (...names: string[]) => new Set(names);
const visit = (at: number, ...names: string[]) => ({ at, names });
const seedVisits = (v: Record<string, unknown>) => setSetting(BROWSER_SITE_VISITS_KEY, JSON.stringify(v));
const separate = (siteContainers: boolean) =>
  (capabilities as jest.Mock).mockReturnValue({ siteContainers, allFramesAtStart: true, isolatedWorld: true });
/** A new launch: the sites the sweep was told to keep. */
const launch = async (now = NOW): Promise<string[]> => {
  resetSweepForTest();
  (isBrowserAvailable as jest.Mock).mockReturnValue(true);
  (sweep as jest.Mock).mockClear();
  await sweepOnBoot(now);
  return ((sweep as jest.Mock).mock.calls[0][0] as string[]).sort();
};

beforeEach(() => {
  resetSweepForTest();
  separate(true);
  (isBrowserAvailable as jest.Mock).mockReturnValue(false);
});
afterAll(() => separate(true));

describe('container choice', () => {
  it('keeps a starred publication\'s site and remembers it', async () => {
    const kind = await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred('the pub') });
    expect(kind).toBe('kept');
    expect(await kept()).toEqual({ 'pub.com': ['the pub'] });
  });

  it('gives any other site its own container and records the visit, a subscribe page included', async () => {
    expect(await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred() }, NOW)).toBe('visited');
    expect(await chooseContainer({ siteKey: 'other.org', starred: starred() }, NOW)).toBe('visited');
    expect(await chooseContainer({ siteKey: 'sub.com', publicationName: 'Sub', starred: starred(), purpose: 'subscribe' }, NOW)).toBe('visited');
    await waitFor(async () => expect(await visits()).toEqual({ 'pub.com': visit(NOW, 'the pub'), 'other.org': visit(NOW), 'sub.com': visit(NOW, 'sub') }));
    expect(await kept()).toEqual({});
  });

  it('keeps a page with no publication when its site is already kept', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'pub.com': ['the pub'] }));
    expect(await chooseContainer({ siteKey: 'pub.com', starred: starred('the pub') })).toBe('kept');
  });

  it('does not wait for the write, and reads the visits once however many pages open', async () => {
    let release = () => {};
    const write = jest.spyOn(settingService, 'setSetting').mockImplementation(() => new Promise<void>((r) => (release = r)));
    const read = jest.spyOn(settingService, 'getSetting');
    try {
      for (const siteKey of ['a.com', 'b.com', 'c.com']) await chooseContainer({ siteKey, starred: starred() });
      expect(read.mock.calls.filter(([k]) => k === BROWSER_SITE_VISITS_KEY)).toHaveLength(1);
      expect(write.mock.calls.length).toBeLessThanOrEqual(3);
      release();
    } finally {
      write.mockRestore();
      read.mockRestore();
    }
  });
});

describe('the 7 days', () => {
  it('start again at every open and at the close', async () => {
    await seedVisits({ 'pub.com': visit(NOW - 6 * DAY) });
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW);
    await waitFor(async () => expect((await visits())['pub.com'].at).toBe(NOW));
    await settleOnClose({ siteKey: 'pub.com', starred: starred(), kind: 'visited' }, NOW + DAY);
    expect((await visits())['pub.com'].at).toBe(NOW + DAY);
    expect(wipeSite).not.toHaveBeenCalled();
    expect(await launch(NOW + 8 * DAY)).toEqual(['pub.com']);
  });

  it('end at the launch sweep, and the cookie choice stays', async () => {
    await saveSiteMode('old.com', 'accept');
    await seedVisits({ 'old.com': visit(NOW - 7 * DAY - 1), 'new.com': visit(NOW - 7 * DAY) });
    expect(await launch()).toEqual(['new.com']);
    expect(Object.keys(await visits())).toEqual(['new.com']);
    expect(await loadSiteModes()).toEqual({ 'old.com': 'accept' });
  });

  it('end at the open too, for an app that never restarted, and the site is wiped before it is used', async () => {
    await seedVisits({ 'pub.com': visit(NOW - 8 * DAY) });
    let wiped = false;
    (wipeSite as jest.Mock).mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 20));
      wiped = true;
    });
    expect(await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW)).toBe('visited');
    expect(wiped).toBe(true);
    expect(wipeSite).toHaveBeenCalledTimes(1);
  });

  it('do not start again when the wipe failed: the page falls back to a throwaway container', async () => {
    await seedVisits({ 'pub.com': visit(NOW - 8 * DAY) });
    (wipeSite as jest.Mock).mockRejectedValueOnce(new Error('native'));
    await expect(chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW)).rejects.toThrow('native');
    await settleOnClose({ siteKey: 'pub.com', starred: starred(), kind: 'ephemeral' }, NOW);
    expect(await launch()).toEqual([]);
  });

  it('never end for a site that is open', async () => {
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW - 8 * DAY);
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW);
    expect(wipeSite).not.toHaveBeenCalled();
  });

  it('never end for a kept site, even opened before the starred set has loaded', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'pub.com': ['the pub'] }));
    await seedVisits({ 'pub.com': visit(NOW - 90 * DAY, 'the pub') });
    expect(await launch()).toEqual(['pub.com']);
    await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred() }, NOW);
    expect(wipeSite).not.toHaveBeenCalled();
  });

  it('never end for the page a payment will reopen, however long it was open', async () => {
    await seedVisits({ 'pay.com': visit(NOW - 9 * DAY) });
    await saveResume({ url: 'https://pay.com/x', siteKey: 'pay.com', publicationName: null, at: NOW - 60_000 });
    expect(await launch()).toEqual(['pay.com']);
    await chooseContainer({ siteKey: 'pay.com', starred: starred() }, NOW);
    expect(wipeSite).not.toHaveBeenCalled();
  });

  it('count a time in the future as now', async () => {
    await seedVisits({ 'pub.com': visit(NOW + 400 * DAY) });
    expect(await launch()).toEqual(['pub.com']);
    expect((await visits())['pub.com'].at).toBe(NOW);
  });

  it('hold for the 50 sites visited last; a kept site is not counted', async () => {
    const all = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`s${i}.com`, visit(NOW - i * 1000)]));
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 's59.com': ['s'] }));
    await seedVisits(all);
    const keep = await launch();
    expect(keep).toHaveLength(51);
    expect(keep).toEqual(expect.arrayContaining(['s0.com', 's49.com', 's59.com']));
    expect(keep).not.toContain('s50.com');
  });

  it('an unreadable row is no visits', async () => {
    for (const raw of ['{bad', 'null', '{"a.com":5,"b.com":{"at":"x","names":[]},"c.com":null}']) {
      await setSetting(BROWSER_SITE_VISITS_KEY, raw);
      expect(await launch()).toEqual([]);
    }
  });
});

describe('deleting', () => {
  it('one site takes its visit, and an open page does not write it back when it closes', async () => {
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW);
    expect(await listBrowserSites()).toEqual([{ siteKey: 'pub.com', mode: null, kept: false }]);
    await forgetSite('pub.com');
    expect(wipeSite).toHaveBeenCalledWith('pub.com');
    await settleOnClose({ siteKey: 'pub.com', starred: starred(), kind: 'visited' }, NOW);
    expect(await listBrowserSites()).toEqual([]);
    expect(await visits()).toEqual({});
  });

  it('from the page keeps the cookie choice', async () => {
    await saveSiteMode('pub.com', 'off');
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW);
    await dropVisit('pub.com');
    expect(await listBrowserSites()).toEqual([{ siteKey: 'pub.com', mode: 'off', kept: false }]);
  });

  it('a reset database takes the copy in memory too', async () => {
    await chooseContainer({ siteKey: 'pub.com', starred: starred() }, NOW);
    await waitFor(async () => expect(await visits()).not.toEqual({}));
    await setSetting(BROWSER_SITE_VISITS_KEY, '');
    resetSiteVisits();
    expect(await listBrowserSites()).toEqual([]);
  });
});

// iOS before 17 and older Android WebViews.
describe('a phone that cannot keep sites apart works as before', () => {
  beforeEach(() => separate(false));

  it('records no visit', async () => {
    expect(await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred() })).toBe('ephemeral');
    await settleOnClose({ siteKey: 'pub.com', starred: starred(), kind: 'ephemeral' });
    expect(wipeSite).not.toHaveBeenCalled();
    expect(await visits()).toEqual({});
    expect(await launch()).toEqual([]);
  });

  it('a subscribe page is provisional and is not wiped at close, so a Yes can still star it', async () => {
    const base = { siteKey: 'pub.com', publicationName: 'The Pub' };
    expect(await chooseContainer({ ...base, starred: starred(), purpose: 'subscribe' })).toBe('provisional');
    await settleOnClose({ ...base, starred: starred(), kind: 'provisional' });
    expect(wipeSite).not.toHaveBeenCalled();
    expect(await kept()).toEqual({ 'pub.com': ['the pub'] });
    // No answer, or No: the next reconcile wipes it.
    expect(await reconcileKept(starred())).toEqual(['pub.com']);
    expect(wipeSite).toHaveBeenCalledWith('pub.com');
  });

  it('a provisional site that was starred meanwhile stays kept through reconcile', async () => {
    await settleOnClose({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred('the pub'), kind: 'provisional' });
    expect(await reconcileKept(starred('the pub'))).toEqual([]);
    expect(wipeSite).not.toHaveBeenCalled();
  });

  it('wipes kept sites that are no longer starred', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'a.com': ['a'], 'b.com': ['b'] }));
    expect(await reconcileKept(starred('a'))).toEqual(['b.com']);
    expect(wipeSite).toHaveBeenCalledWith('b.com');
    expect(await kept()).toEqual({ 'a.com': ['a'] });
  });
});

describe('reconcile', () => {
  it('unstarring wipes nothing: the site keeps the rest of its 7 days', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'a.com': ['a'], 'b.com': ['b'], 'c.com': ['c'] }));
    await seedVisits({ 'b.com': visit(NOW - 3 * DAY, 'b') });
    await reconcileKept(starred('a'), NOW);
    expect(wipeSite).not.toHaveBeenCalled();
    expect(await kept()).toEqual({ 'a.com': ['a'] });
    // c.com was kept before visits were recorded: its time starts now.
    expect(await visits()).toEqual({ 'b.com': visit(NOW - 3 * DAY, 'b'), 'c.com': visit(NOW, 'c') });
    expect(await launch(NOW + 5 * DAY)).toEqual(['a.com', 'c.com']);
  });

  it('a Yes to "Did you subscribe?" keeps the sign-in for good, with no further visit', async () => {
    const site = { siteKey: 'pub.com', publicationName: 'The Pub', starred: starred() };
    const kind = await chooseContainer({ ...site, purpose: 'subscribe' }, NOW);
    await settleOnClose({ ...site, kind }, NOW);
    await reconcileKept(starred('the pub'), NOW);
    expect(await kept()).toEqual({ 'pub.com': ['the pub'] });
    expect(await launch(NOW + 60 * DAY)).toEqual(['pub.com']);
  });

  it('is never run before the starred set has loaded', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'a.com': ['a'] }));
    const ctx = useUserGeoLanguageContext as jest.Mock;
    ctx.mockReturnValue(null);
    const { rerender } = await renderHook(() => useStarredPublicationsSync());
    await new Promise((r) => setTimeout(r, 50));
    expect(wipeSite).not.toHaveBeenCalled();
    expect(await kept()).toEqual({ 'a.com': ['a'] });

    ctx.mockReturnValue({ preferredPublications: new Set<string>() });
    await rerender({});
    await waitFor(async () => expect(await kept()).toEqual({}));
  });
});
