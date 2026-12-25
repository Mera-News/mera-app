// sentry-init: the publication page scrub. Which publications a reader opens
// is reading history; it must not ride out on a breadcrumb or an event.

import { FAULT_CAPS } from '@/lib/browser/browser-faults';

const mockSentryInit = jest.fn();
jest.mock('@sentry/react-native', () => ({
  init: mockSentryInit,
  setContext: jest.fn(),
  setTag: jest.fn(),
  feedbackIntegration: jest.fn(() => ({ name: 'FeedbackIntegration' })),
  breadcrumbsIntegration: jest.fn(() => ({ name: 'Breadcrumbs' })),
}));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1', nativeBuildVersion: '1' }));
jest.mock('expo-updates', () => ({ updateId: 'u', channel: 'production', runtimeVersion: '1', isEmbeddedLaunch: false }));

type Crumb = { message?: string; category?: string; data?: Record<string, unknown> };
type Config = {
  beforeBreadcrumb: (c: Crumb) => Crumb;
  beforeSend: (e: { breadcrumbs?: Crumb[]; extra?: Record<string, unknown> }) => {
    breadcrumbs?: Crumb[];
    extra?: Record<string, unknown>;
  };
};

let config: Config;
let scrub: (c: Crumb) => Crumb;

beforeAll(() => {
  (global as { __DEV__?: boolean }).__DEV__ = false;
  jest.isolateModules(() => {
    const mod = require('@/lib/sentry-init') as typeof import('@/lib/sentry-init');
    scrub = mod.scrubPublicationPageCrumb;
  });
  config = mockSentryInit.mock.calls[0][0] as Config;
});

afterAll(() => {
  (global as { __DEV__?: boolean }).__DEV__ = true;
});

describe('publication page scrub', () => {
  it('beforeBreadcrumb drops the PublicationProfile variables, keeping the operation name', () => {
    const out = config.beforeBreadcrumb({
      category: 'graphql',
      data: {
        operationName: 'PublicationProfile',
        variables: { name: 'Times of India', countryCode: 'IND' },
        name: 'Times of India',
        countryCode: 'IND',
        newsPublisherId: 'p1',
      },
    });
    expect(out.data).toEqual({ operationName: 'PublicationProfile' });
  });

  it('beforeBreadcrumb scrubs the PublicationProfileLegacy operation the same way', () => {
    const out = config.beforeBreadcrumb({
      category: 'graphql',
      data: { operationName: 'PublicationProfileLegacy', variables: { name: 'Times of India' }, newsPublisherId: 'p1' },
    });
    expect(out.data).toEqual({ operationName: 'PublicationProfileLegacy' });
  });

  it('beforeBreadcrumb scrubs the PublicationReadingCriteria operation the same way', () => {
    const out = config.beforeBreadcrumb({
      category: 'graphql',
      data: { operationName: 'PublicationReadingCriteria', variables: { name: 'Times of India', countryCode: 'IND' } },
    });
    expect(out.data).toEqual({ operationName: 'PublicationReadingCriteria' });
  });

  it('strips the page route query string from messages and data, anywhere', () => {
    const out = scrub({
      category: 'navigation',
      message: 'Navigated to /logged-in/publication?name=Le%20Monde&country=FRA',
      data: { to: 'logged-in/publication?publisherId=p1', nested: ['/logged-in/publication?name=X'], url: 'https://lemonde.fr' },
    });
    expect(out.message).toBe('Navigated to /logged-in/publication');
    expect(out.data).toEqual({ to: 'logged-in/publication', nested: ['/logged-in/publication'] });
  });

  it('drops the website link: `url` on a crumb about the page, `homepageUrl` anywhere', () => {
    expect(scrub({ message: 'open /logged-in/publication', data: { url: 'https://lemonde.fr' } }).data).toEqual({});
    expect(scrub({ data: { homepageUrl: 'https://lemonde.fr', ok: 1 } }).data).toEqual({ ok: 1 });
  });

  it('leaves unrelated crumbs alone: exact keys only, sibling routes untouched', () => {
    const crumb = {
      category: 'graphql',
      message: 'GraphQL expected error',
      data: { operationName: 'GetUserPersona', name: 'kept', url: 'https://api', route: '/logged-in/publication-history?x=1' },
    };
    expect(scrub(JSON.parse(JSON.stringify(crumb)))).toEqual(crumb);
  });

  it('beforeSend scrubs breadcrumbs and extra the same way', () => {
    const event = config.beforeSend({
      breadcrumbs: [{ data: { operationName: 'PublicationProfile', variables: { name: 'X' } } }],
      extra: { screen: '/logged-in/publication?name=X', name: 'X' },
    });
    expect(event.breadcrumbs?.[0].data).toEqual({ operationName: 'PublicationProfile' });
    expect(event.extra).toEqual({ screen: '/logged-in/publication' });
  });
});

describe('a browser fault', () => {
  it('any other event keeps the user id', () => {
    expect(config.beforeSend({ message: 'Auth circuit breaker tripped', user: { id: 'u1' } } as never)).toMatchObject({ user: { id: 'u1' } });
  });

  // Every key the browser's reports use: the scrub hides a key by its name, and a hidden count is a useless event.
  const extra = {
    stage: 'cloud', engine: 'cloud', phone: 'ready', cause: 'limit', ms: 1, batches: 1, refines: 1, shown: 1, drafts: 1,
    cloudNodes: 1, cloudFails: 1, emptyPercent: 25, crashes: 1,
  };

  it.each(Object.keys(FAULT_CAPS))('"%s" leaves with its counts only: no crumbs, no language, no user', (message) => {
    const out = config.beforeSend({
      message,
      user: { id: 'u1' },
      extra: { ...extra },
      breadcrumbs: [{ message: 'Page batch failed', data: { source: 'nl', target: 'en' } }],
      tags: { app_language: 'en', release_channel: 'production' },
      contexts: { mera_app_state: { app_language: 'en' }, culture: { locale: 'en_NL' }, app: { app_version: '1.5.0' } },
    } as never);
    expect(out).toEqual({ message, extra, tags: { release_channel: 'production' }, contexts: { app: { app_version: '1.5.0' } } });
  });
});

describe('free text in a message', () => {
  it.each([
    ['in quotes', 'story "zebra crossing by my flat": server returned 3 ids', 'story [redacted]: server returned 3 ids'],
    ['in single quotes', "no match for 'zebra's crossing', 3 left", 'no match for [redacted], 3 left'],
    ['in another script', 'story ज़ेबरा क्रॉसिंग: server returned 3 ids', 'story [redacted] [redacted]: server returned 3 ids'],
    ['in accented words', 'story Zébra (row a1b2): 3 ids', 'story [redacted] (row a1b2): 3 ids'],
    // The known gap: plain English with no quotes looks like our own words.
    ['in plain English', 'story zebra crossing: 3 ids', 'story zebra crossing: 3 ids'],
    ['that is only counts and ids', "can't reach batch 1f9c-22: 3 of 40 — retrying", "can't reach batch 1f9c-22: 3 of 40 — retrying"],
  ])('%s', (_, message, expected) => {
    expect(config.beforeBreadcrumb({ message }).message).toBe(expected);
  });

  it('beforeSend cleans the event, crumb and exception messages, keeping a property name', () => {
    const quoted = 'x "zebra crossing"';
    const out = config.beforeSend({
      message: quoted,
      fingerprint: [quoted],
      extra: { message: quoted },
      breadcrumbs: [{ message: quoted }],
      exception: { values: [{ value: `Cannot read property 'title' of ${quoted}` }] },
    } as never);
    expect(JSON.stringify(out)).not.toContain('zebra');
    expect(JSON.stringify(out)).toContain("'title'");
  });

  it.each([
    'got invalid value "zebra"',
    '"the "zebra farm" near us"',
    '{"error":"bad fact: zebra my daughter',
    "bad fact 'my zebra",
    'Unable to open URL: https://paper.example/account?reader=zebra',
  ])('leaves nothing of %s, in a message or a data value', (text) => {
    const crumb = config.beforeBreadcrumb({ message: text, data: { error: text, list: [text] } });
    expect(JSON.stringify(crumb)).not.toContain('zebra');
  });

  it('beforeSend blanks a parse or GraphQL exception but keeps its codes', () => {
    const out = config.beforeSend({
      exception: { values: [{ type: 'SyntaxError', value: 'zebra' }, { type: 'CombinedGraphQLErrors', value: 'BAD_USER_INPUT' }] },
    } as never) as unknown as { exception: { values: { value: string }[] } };
    expect(out.exception.values.map((v) => v.value)).toEqual(['[redacted]', 'BAD_USER_INPUT']);
  });

  it('a long message costs little', () => {
    const start = Date.now();
    config.beforeBreadcrumb({ message: 'a'.repeat(200_000) + '«'.repeat(200_000) });
    expect(Date.now() - start).toBeLessThan(500);
  });
});
