import { normalizeLegacyHref } from '../legacy-href';

const TABS = '/logged-in/app_container';

describe('normalizeLegacyHref', () => {
  it.each([
    // The four old tabs.
    [`${TABS}/profile`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/for_you`, { pathname: `${TABS}/feed` }],
    [`${TABS}/around`, { pathname: `${TABS}/world` }],
    [`${TABS}/settings`, { pathname: `${TABS}/you`, page: 'settings' }],
    // The six root stubs.
    ['/logged-in/share-stats', { pathname: `${TABS}/library`, page: 'stats' }],
    // The Stats live under History now; an old card id has nowhere to land.
    ['/logged-in/share-stats?card=keep', { pathname: `${TABS}/library`, page: 'stats' }],
    ['/logged-in/saved-suggestions', { pathname: `${TABS}/library`, page: 'saved' }],
    // History is a screen in the Library stack, not a page.
    ['/logged-in/visited-publications', { pathname: `${TABS}/library/history` }],
    // The inbox is Library's last page.
    ['/logged-in/notifications', { pathname: `${TABS}/library`, page: 'notifications' }],
    [`${TABS}/feed/notifications`, { pathname: `${TABS}/library`, page: 'notifications' }],
    ['/logged-in/profile-advanced', { pathname: `${TABS}/feed`, page: 'profile' }],
    ['/logged-in/config-panel', { pathname: `${TABS}/feed`, page: 'profile' }],
    // Profile's screens are in the For you stack, from the old Profile tab and the You stack alike;
    // Tidy up is the inbox.
    [`${TABS}/profile/sources`, { pathname: `${TABS}/feed/sources` }],
    [
      `${TABS}/profile/fact?factId=f1&statement=F1&x=y`,
      { pathname: `${TABS}/feed/fact`, params: { factId: 'f1', statement: 'F1' } },
    ],
    // Facts, Places and Settings > Feed algorithm are For you pages.
    [`${TABS}/you/facts`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/feed/facts`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/feed/locations`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/you/feed-algorithm`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/you/locations`, { pathname: `${TABS}/feed`, page: 'profile' }],
    [`${TABS}/you/sources`, { pathname: `${TABS}/feed/sources` }],
    [`${TABS}/you/activity`, { pathname: `${TABS}/feed/activity` }],
    [
      `${TABS}/you/fact?factId=f2&statement=F2`,
      { pathname: `${TABS}/feed/fact`, params: { factId: 'f2', statement: 'F2' } },
    ],
    [`${TABS}/you/hygiene-review`, { pathname: `${TABS}/library`, page: 'notifications' }],
    ['/logged-in/hygiene-review', { pathname: `${TABS}/library`, page: 'notifications' }],
    [
      '/logged-in/fact-feed?factId=f1&statement=Lives%20in%20Berlin&via=section',
      { pathname: `${TABS}/feed/interest`, params: { factId: 'f1', statement: 'Lives in Berlin', via: 'section' } },
    ],
  ])('%s', (href, target) => {
    expect(normalizeLegacyHref(href)).toEqual(target);
  });

  it('drops params the destination does not read', () => {
    expect(normalizeLegacyHref(`${TABS}/for_you?subTab=factChecks`)).toEqual({ pathname: `${TABS}/feed` });
    expect(normalizeLegacyHref('/logged-in/share-stats?card=reach&x=1')).toEqual({
      pathname: `${TABS}/library`, page: 'stats',
    });
  });

  it.each([
    'meraapp://logged-in/app_container/around',
    'logged-in/app_container/around',
    `${TABS}/around/`,
    `${TABS}/around#top`,
  ])('accepts the deep link form %s', (href) => {
    expect(normalizeLegacyHref(href)).toEqual({ pathname: `${TABS}/world` });
  });

  it.each([`${TABS}/feed`, `${TABS}/feed/sources`, `${TABS}/stories`, `${TABS}/you/backup`, '/logged-in/article-detail?articleId=a1', '/logged-in/fact-feed-x', '', '/'])(
    'leaves %p alone',
    (href) => {
      expect(normalizeLegacyHref(href)).toBeNull();
    },
  );

  it('drops a malformed escape, not the link', () => {
    expect(normalizeLegacyHref('/logged-in/fact-feed?factId=%E0%A4%A&via=next')).toEqual({
      pathname: `${TABS}/feed/interest`, params: { via: 'next' },
    });
  });
});
