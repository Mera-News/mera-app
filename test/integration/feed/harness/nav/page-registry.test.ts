import {
  DEFAULT_PAGE_ORDER,
  PAGE_META,
  TAB_ORDER,
  tabOrderFor,
  alpha2OfPage,
  countryPageId,
  isCountryPage,
  isPublicationPage,
  publicationPageId,
  publisherIdOfPage,
  pageMeta,
  tabForSurface,
  tabOfPage,
  LIBRARY_SCREENS,
  TAB_LABEL_KEYS,
  type FixedPageId,
} from '@/components/custom/nav/page-registry';

describe('page-registry', () => {
  it('orders the tabs by Mera AI access: Free starts on Stories', () => {
    expect(tabOrderFor('off')).toEqual(['stories', 'world', 'feed', 'library', 'you']);
    expect(tabOrderFor('on')).toEqual(TAB_ORDER);
    expect(tabOrderFor('unknown')).toEqual(TAB_ORDER);
  });

  it('places every default page in the tab whose order lists it', () => {
    for (const [tab, ids] of Object.entries(DEFAULT_PAGE_ORDER)) {
      for (const id of ids) expect(PAGE_META[id].tab).toBe(tab);
    }
    expect(PAGE_META.world.tab).toBe('world');
  });

  it('keeps only Feed mounted outside the pager window', () => {
    const kept = (Object.keys(PAGE_META) as FixedPageId[]).filter((id) => PAGE_META[id].keepMounted);
    expect(kept).toEqual(['feed']);
  });

  it('keeps explainers for Feed, Stories, World and the inbox only', () => {
    const withHelp = (Object.keys(PAGE_META) as FixedPageId[]).filter((id) => PAGE_META[id].explainer !== null);
    expect(withHelp.sort()).toEqual(['feed', 'notifications', 'stories', 'world']);
  });

  it('For you has Feed and Profile, Stories one page, Library four with Inbox, Settings one', () => {
    expect(DEFAULT_PAGE_ORDER.feed).toEqual(['feed', 'profile']);
    expect(DEFAULT_PAGE_ORDER.stories).toEqual(['stories']);
    // History left the pills (a pushed screen now); Stats reads Activity.
    expect(DEFAULT_PAGE_ORDER.library).toEqual(['saved', 'checks', 'stats', 'notifications']);
    expect(DEFAULT_PAGE_ORDER.you).toEqual(['settings']);
    expect(tabOfPage('notifications')).toBe('library');
    expect(tabOfPage('profile')).toBe('feed');
    expect(tabOfPage('stories')).toBe('stories');
  });

  it('labels the inbox pill Inbox and the tabs For you, Stories, Explore, Library, Settings', () => {
    const en = require('@/lib/locales/en.json');
    expect(en.nav.page.inbox).toBe('Inbox');
    const get = (key: string) => key.split('.').reduce((o: Record<string, unknown>, k) => o[k] as Record<string, unknown>, en) as unknown as string;
    expect(get(PAGE_META.notifications.labelKey)).toBe('Inbox');
    expect(TAB_ORDER.map((tab) => get(TAB_LABEL_KEYS[tab]))).toEqual(['For you', 'Stories', 'Explore', 'Library', 'Settings']);
  });

  it('round-trips country page ids as uppercase alpha-2', () => {
    expect(countryPageId('de')).toBe('country:DE');
    expect(isCountryPage('country:DE')).toBe(true);
    expect(isCountryPage('country:')).toBe(false);
    expect(isCountryPage('world')).toBe(false);
    expect(alpha2OfPage('country:XK')).toBe('XK');
    expect(alpha2OfPage('feed')).toBeNull();
  });

  it('puts country pages in World with World’s one-paragraph explainer', () => {
    expect(tabOfPage('country:FR')).toBe('world');
    expect(pageMeta('country:FR').tab).toBe('world');
    expect(pageMeta('world').explainer?.paragraphKeys).toEqual(['world.explainer.justMath']);
    expect(pageMeta('country:FR').explainer).toEqual(pageMeta('world').explainer);
  });

  it('maps surfaces to tabs, Search to none', () => {
    expect(tabForSurface('search')).toBeNull();
    expect(tabForSurface('interest:abc')).toBe('feed');
    expect(tabForSurface('sources')).toBe('feed');
    expect(tabForSurface('facts')).toBe('feed');
    expect(tabForSurface('activity')).toBe('feed');
    expect(tabForSurface('settings:notifications')).toBe('you');
    expect(tabForSurface('settings:feed-algorithm')).toBe('you');
    expect(tabForSurface('settings:backup')).toBe('you');
    expect(tabForSurface('checks')).toBe('library');
    for (const screen of LIBRARY_SCREENS) expect(tabForSurface(screen)).toBe('library');
    expect(tabForSurface('country:NL')).toBe('world');
  });

  it('makes pub:<id> pages that live in Explore with World\'s shape', () => {
    expect(publicationPageId('abc')).toBe('pub:abc');
    expect(isPublicationPage('pub:abc')).toBe(true);
    expect(isPublicationPage('pub:')).toBe(false);
    expect(isPublicationPage('country:DE')).toBe(false);
    expect(publisherIdOfPage('pub:abc')).toBe('abc');
    expect(publisherIdOfPage('country:DE')).toBeNull();
    expect(pageMeta('pub:abc').tab).toBe('world');
    expect(tabOfPage('pub:abc')).toBe('world');
    expect(tabForSurface('pub:abc')).toBe('world');
    expect(TAB_LABEL_KEYS.world).toBe('tabs.exploreTitle');
  });

  it('labels the Stats pill Activity', () => {
    const en = require('@/lib/locales/en.json');
    expect(PAGE_META.stats.labelKey).toBe('nav.page.stats');
    expect(en.nav.page.stats).toBe('Activity');
  });

  it('orders tabs For you, Stories, Explore, Library, Settings', () => {
    expect(TAB_ORDER).toEqual(['feed', 'stories', 'world', 'library', 'you']);
  });
});
