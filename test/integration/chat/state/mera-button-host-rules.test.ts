// host-rules.ts: where the Mera button shows, the one frame it rests and drags in, and which chat a
// tap opens. The functions are pure, but the module reaches the logger through lib/navigation/tab-bar,
// which the unit project cannot load, so they run here. The cases that read the real stores are in
// mera-button-host.test.ts.
import { cornerPoint, MERA_CORNERS } from '@/components/custom/mera-button/corner';
import {
  buttonContextFor,
  lastKnown,
  meraButtonFrame,
  meraButtonVisible,
  OVERLAY_PROPS,
  routeKindFor,
} from '@/components/custom/mera-button/host-rules';

describe('routeKindFor', () => {
  it('classifies tabs, their pushed screens, Search and the article pages', () => {
    expect(routeKindFor(['logged-in', 'app_container', 'feed'])).toBe('tab');
    expect(routeKindFor(['logged-in', 'app_container', 'feed', 'facts'])).toBe('tab');
    expect(routeKindFor(['logged-in', 'app_container', 'stories'])).toBe('tab');
    expect(routeKindFor(['logged-in', 'search'])).toBe('search');
    expect(routeKindFor(['logged-in', 'article-detail'])).toBe('article');
    expect(routeKindFor(['logged-in', 'suggestion-detail'])).toBe('article');
    expect(routeKindFor(['logged-in', 'story-timeline'])).toBe('story');
  });

  it('puts everything else outside the allowlist', () => {
    expect(routeKindFor(['logged-in', 'onboarding'])).toBe('other');
    // The publication page has no Mera button (owner).
    expect(routeKindFor(['logged-in', 'publication'])).toBe('other');
    expect(routeKindFor(['logged-in', 'feedback-request'])).toBe('other');
    expect(routeKindFor(['auth'])).toBe('other');
    expect(routeKindFor([])).toBe('other');
  });
});

describe('meraButtonVisible', () => {
  const shown = { route: 'tab' as const, hydrated: true, chatOpen: false, arrangeOpen: false, keyboardUp: false, scrolledAway: false, meraAi: 'on' as const };

  it('steps aside while the reader scrolls down', () => {
    expect(meraButtonVisible({ ...shown, scrolledAway: true })).toBe(false);
  });

  it('shows only while Mera AI is on: Free and the unsettled launch show no button', () => {
    expect(meraButtonVisible({ ...shown, meraAi: 'off' })).toBe(false);
    expect(meraButtonVisible({ ...shown, meraAi: 'unknown' })).toBe(false);
    expect(meraButtonVisible({ ...shown, meraAi: 'on' })).toBe(true);
  });

  it('shows on every allowed route with nothing in the way', () => {
    for (const route of ['tab', 'article', 'search', 'story'] as const) {
      expect(meraButtonVisible({ ...shown, route })).toBe(true);
    }
  });

  it('never shows outside the allowlist, before hydration, or with the chat open', () => {
    expect(meraButtonVisible({ ...shown, route: 'other' })).toBe(false);
    expect(meraButtonVisible({ ...shown, hydrated: false })).toBe(false);
    expect(meraButtonVisible({ ...shown, chatOpen: true })).toBe(false);
    expect(meraButtonVisible({ ...shown, route: 'article', chatOpen: true })).toBe(false);
  });

  it('hides for the keyboard on a tab and Search and for Arrange on a tab, but rides the keyboard on articles and stories', () => {
    expect(meraButtonVisible({ ...shown, keyboardUp: true })).toBe(false);
    expect(meraButtonVisible({ ...shown, arrangeOpen: true })).toBe(false);
    expect(meraButtonVisible({ ...shown, route: 'search', keyboardUp: true })).toBe(false);
    expect(meraButtonVisible({ ...shown, route: 'search' })).toBe(true);
    expect(meraButtonVisible({ ...shown, route: 'article', keyboardUp: true })).toBe(true);
    expect(meraButtonVisible({ ...shown, route: 'story', keyboardUp: true })).toBe(true);
  });
});

describe('lastKnown', () => {
  it('keeps the last real value while the next one is in flight', () => {
    expect(lastKnown('feed', null)).toBe('feed');
    expect(lastKnown('feed', 'world')).toBe('world');
    expect(lastKnown<string>(null, null)).toBeNull();
  });
});

describe('buttonContextFor', () => {
  const article = { articleId: 'a1', title: 'Headline' };

  it('opens Mera on the article on an article page', () => {
    expect(buttonContextFor('article', article)).toEqual({
      kind: 'article-suggestion',
      articleId: 'a1',
      suggestionId: undefined,
      articleTitle: 'Headline',
    });
  });

  it("leaves tabs and Search to the page's own context", () => {
    expect(buttonContextFor('tab', article)).toBeUndefined();
    expect(buttonContextFor('search', null)).toBeUndefined();
  });

  it('falls back to the page context when the article has no id', () => {
    expect(buttonContextFor('article', { title: 'x' })).toBeUndefined();
    expect(buttonContextFor('article', null)).toBeUndefined();
  });
});

describe('OVERLAY_PROPS', () => {
  it('keeps the full-screen wrapper out of the accessibility tree and flattenable', () => {
    for (const key of [
      'accessible',
      'accessibilityViewIsModal',
      'accessibilityElementsHidden',
      'importantForAccessibility',
      'testID',
      'nativeID',
      'collapsable',
    ]) {
      expect(OVERLAY_PROPS).not.toHaveProperty(key);
    }
    expect(OVERLAY_PROPS.pointerEvents).toBe('box-none');
  });
});

describe('meraButtonFrame', () => {
  const size = { width: 390, height: 844 };
  // iPhone, after the tabs reported: header bottom 99 (47 + 52), bar top 83.
  const g = { tabHeaderBottom: 99, tabBarTop: 83, insetsTop: 47, insetsBottom: 34 };

  it('rests every corner at the same point on a tab, an article and Search', () => {
    // The route is not an input: one frame serves every route.
    const frames = (['tab', 'article', 'search'] as const).map(() => meraButtonFrame(size, g));
    for (const c of MERA_CORNERS) {
      const points = frames.map((f) => cornerPoint(c, f));
      expect(points[1]).toEqual(points[0]);
      expect(points[2]).toEqual(points[0]);
    }
  });

  it('sits 12pt under the tab header and 13pt above the tab bar', () => {
    const f = meraButtonFrame(size, g);
    expect(f.top).toBe(111);
    expect(cornerPoint('br', f).y + f.size).toBe(844 - 83 - 13);
  });

  it('estimates the header and the bar until a tab has measured them', () => {
    const f = meraButtonFrame(size, { ...g, tabHeaderBottom: null, tabBarTop: null });
    expect(f.top).toBe(47 + 52 + 12);
    expect(f.bottom).toBeGreaterThan(34 + 13);
  });
});
