// Account deletion and sign-out wipe through wipeAllLocalUserData, which clears every site's data.
import { wipeAllLocalUserData } from '@/lib/security/local-wipe';
import { BROWSER_SITE_VISITS_KEY, deleteAllSiteData, listBrowserSites, loadResume, resetSiteVisits, saveResume, saveSiteMode } from '@/lib/browser/browser-state';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { BROWSER_COOKIE_SITE_MODES_KEY, BROWSER_KEPT_SITES_KEY } from '@/lib/browser/site-keep';

const mockWipeAll = jest.fn(async () => undefined);
jest.mock('mera-news-browser', () => ({ wipeAll: () => mockWipeAll() }));

it('clears the in-app browser sites on a local wipe', async () => {
  await wipeAllLocalUserData();
  expect(mockWipeAll).toHaveBeenCalledTimes(1);
});

it('a failing browser module never blocks the wipe', async () => {
  mockWipeAll.mockRejectedValueOnce(new Error('native gone'));
  await expect(wipeAllLocalUserData()).resolves.toBeUndefined();
});

it('Delete all site data also drops the visited-site lists and the resume record', async () => {
  await saveSiteMode('pub.com', 'accept' as never);
  await saveResume({ url: 'https://pub.com/a', siteKey: 'pub.com', publicationName: null, at: Date.now() });
  await setSetting(BROWSER_SITE_VISITS_KEY, JSON.stringify({ 'pub.com': { at: Date.now(), names: [] } }));
  await deleteAllSiteData();
  expect(mockWipeAll).toHaveBeenCalled();
  expect(JSON.parse((await getSetting(BROWSER_COOKIE_SITE_MODES_KEY)) || '{}')).toEqual({});
  expect(JSON.parse((await getSetting(BROWSER_KEPT_SITES_KEY)) || '{}')).toEqual({});
  expect(await getSetting(BROWSER_SITE_VISITS_KEY)).toBe('{}');
  expect(await loadResume()).toBeNull();
});

it('a sign-out forgets the visited sites, the copy in memory included', async () => {
  resetSiteVisits();
  await setSetting(BROWSER_SITE_VISITS_KEY, JSON.stringify({ 'pub.com': { at: Date.now(), names: [] } }));
  expect(await listBrowserSites()).toHaveLength(1);
  await wipeAllLocalUserData();
  expect(await listBrowserSites()).toEqual([]);
});
