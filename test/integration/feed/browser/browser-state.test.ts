// The keep rule over the real settings rows: which container a site gets, what a close settles,
// and that kept sites are never reconciled before the starred set has loaded.
import { renderHook, waitFor } from '@testing-library/react-native';
import { wipeSite } from 'mera-news-browser';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { chooseContainer, reconcileKept, settleOnClose } from '@/lib/browser/browser-state';
import { BROWSER_KEPT_SITES_KEY } from '@/lib/browser/site-keep';
import { useStarredPublicationsSync } from '@/components/custom/cards/use-starred-publications-sync';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';

jest.mock('@/lib/user-context/user-geo-language-context', () => ({ useUserGeoLanguageContext: jest.fn() }));

const kept = async () => JSON.parse((await getSetting(BROWSER_KEPT_SITES_KEY)) || '{}');
const starred = (...names: string[]) => new Set(names);

describe('container choice', () => {
  it('keeps a starred publication\'s site and remembers it', async () => {
    const kind = await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred('the pub') });
    expect(kind).toBe('kept');
    expect(await kept()).toEqual({ 'pub.com': ['the pub'] });
  });

  it('gives an unstarred publication, and a page with no publication, the throwaway container', async () => {
    expect(await chooseContainer({ siteKey: 'pub.com', publicationName: 'The Pub', starred: starred() })).toBe('ephemeral');
    expect(await chooseContainer({ siteKey: 'other.org', starred: starred() })).toBe('ephemeral');
    expect(await kept()).toEqual({});
  });

  it('keeps a page with no publication when its site is already kept', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'pub.com': ['the pub'] }));
    expect(await chooseContainer({ siteKey: 'pub.com', starred: starred('the pub') })).toBe('kept');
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

  it('an ephemeral close settles nothing', async () => {
    await settleOnClose({ siteKey: 'a.com', starred: starred(), kind: 'ephemeral' });
    expect(wipeSite).not.toHaveBeenCalled();
  });
});

describe('reconcile', () => {
  it('wipes kept sites that are no longer starred', async () => {
    await setSetting(BROWSER_KEPT_SITES_KEY, JSON.stringify({ 'a.com': ['a'], 'b.com': ['b'] }));
    expect(await reconcileKept(starred('a'))).toEqual(['b.com']);
    expect(wipeSite).toHaveBeenCalledWith('b.com');
    expect(await kept()).toEqual({ 'a.com': ['a'] });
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
    await waitFor(() => expect(wipeSite).toHaveBeenCalledWith('a.com'));
  });
});
