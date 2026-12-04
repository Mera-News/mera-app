// publication-profile-service: what the publication page knows about ONE
// publication (name, website, type, languages, categories, official flag,
// country, and every source name it publishes under).
//
// Keyed by either the publisher id (Sources rows, article detail) or the raw
// name plus country a feed row carries (cards: feed rows have no publication
// id). Never a feed id. The server collapses a name + country onto its
// publisher.
//
// - `no-cache`: the page is opened on a tap and shows current catalogue data.
//   Nothing is persisted here; the only thing kept is the publisher's source
//   names, in memory (publisher-source-names.ts), so more/fewer can reach every
//   name without another request.
// - `GRAPHQL_VALIDATION_FAILED` means this bundle is ahead of its server (an
//   OTA shipped before `publicationProfile` was live). That is `unsupported`
//   for the rest of the session, never persisted, and never a Sentry event
//   (`expectedErrorCodes`). The page then shows what its entry point knew.
// - Offline is decided before any request (`isConnected === false`, the raw
//   device link, never the `isOnline()` latch) and is left the moment the link
//   returns.
//
// The network and the device checks are PORTS, injected, so the hook can be
// tested without Apollo, the database or NetInfo. The default ports require
// those lazily for the same reason.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gql } from '@apollo/client';
import logger from '@/lib/logger';
import { rememberPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import type { QueryPublicationProfileArgs } from '@/lib/generated/graphql-types';

/** One publication, as the page shows it. */
interface PublicationProfile {
  newsPublisherId: string;
  name: string;
  /** The name in the reader's language, when the server has one. */
  displayName: string | null;
  homepageUrl: string | null;
  publicationType: string | null;
  categories: string[];
  languages: string[];
  /** A government or regulator publication. */
  isOfficial: boolean;
  countryCode: string;
  countryName: string | null;
  /** Every source `publication_name` under this publisher. Keys more/fewer. */
  sourceNames: string[];
  /** The publisher's own subscribe page, or null when it has none. */
  subscriptionUri: string | null;
  /** The phone reading score, a whole number 0..100, or null when it has none. */
  readingScore: number | null;
}

/** How the page was opened: a publisher id, or the name + country a feed row carries. */
export type PublicationProfileKey =
  | { readonly publisherId: string }
  | { readonly rawName: string; readonly countryCode: string | null | undefined };

type PublicationProfileState =
  | 'loading'
  | 'ready'
  | 'error'
  | 'offline'
  | 'unsupported'
  | 'notFound';

interface PublicationProfileResult {
  state: PublicationProfileState;
  /** Set only in `ready`. */
  profile: PublicationProfile | null;
  /** Ask again (after `error`, or `offline` once the link is back). */
  retry: () => void;
  /** This server lacks `readingScore` (older than the app): no score line is reserved. */
  scoreLatched: boolean;
}

/** The server does not know `publicationProfile` (an app ahead of its server). */
class PublicationProfileUnsupportedError extends Error {
  readonly unsupported = true as const;
  constructor() {
    super('publicationProfile is not supported by this server');
    this.name = 'PublicationProfileUnsupportedError';
  }
}

export interface PublicationProfilePorts {
  /** Null when no publication matches the key. Rejects with
   *  {@link PublicationProfileUnsupportedError} on an unknown query. */
  fetch(key: PublicationProfileKey, appLanguage: string): Promise<PublicationProfile | null>;
  /** True only when the device link is known to be down. */
  isOffline(): boolean;
  /** Calls back when the device link comes back. Returns an unsubscribe. */
  onReconnect(listener: () => void): () => void;
}

const PUBLICATION_PROFILE = gql`
  query PublicationProfile(
    $newsPublisherId: ID
    $name: String
    $countryCode: String
    $language: String
  ) {
    publicationProfile(
      newsPublisherId: $newsPublisherId
      name: $name
      countryCode: $countryCode
      language: $language
    ) {
      newsPublisherId
      name
      displayName
      homepageUrl
      publicationType
      categories
      languages
      isOfficial
      countryCode
      countryName
      sourceNames
      subscriptionUri
      readingScore
    }
  }
`;

/** Today's document, for a server that has no `readingScore` yet. */
const PUBLICATION_PROFILE_LEGACY = gql`
  query PublicationProfileLegacy(
    $newsPublisherId: ID
    $name: String
    $countryCode: String
    $language: String
  ) {
    publicationProfile(
      newsPublisherId: $newsPublisherId
      name: $name
      countryCode: $countryCode
      language: $language
    ) {
      newsPublisherId
      name
      displayName
      homepageUrl
      publicationType
      categories
      languages
      isOfficial
      countryCode
      countryName
      sourceNames
      subscriptionUri
    }
  }
`;

/** GraphQL error codes on a rejection (Apollo 4 `errors`, Apollo 3 `graphQLErrors`). */
function graphQLErrorCodes(err: unknown): string[] {
  if (!err || typeof err !== 'object') return [];
  const list = (err as { errors?: unknown }).errors ?? (err as { graphQLErrors?: unknown }).graphQLErrors;
  if (!Array.isArray(list)) return [];
  return list
    .map((e) => (e as { extensions?: { code?: unknown } })?.extensions?.code)
    .filter((c): c is string => typeof c === 'string');
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** A trust boundary: only a finite number in 0..100 is a score. */
function scoreOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : null;
}

/** Defensive shape check: a partial or malformed row is "not found", never a crash. */
function toPublicationProfile(raw: unknown, withScore: boolean): PublicationProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.newsPublisherId);
  const name = str(r.name);
  if (!id || !name) return null;
  return {
    newsPublisherId: id,
    name,
    displayName: str(r.displayName),
    homepageUrl: str(r.homepageUrl),
    publicationType: str(r.publicationType),
    categories: strings(r.categories),
    languages: strings(r.languages),
    isOfficial: r.isOfficial === true,
    countryCode: str(r.countryCode) ?? '',
    countryName: str(r.countryName),
    sourceNames: strings(r.sourceNames),
    subscriptionUri: str(r.subscriptionUri),
    readingScore: withScore ? scoreOf(r.readingScore) : null,
  };
}

/** The variables for a key: exactly one of the two modes, as the server requires. */
function profileVariables(key: PublicationProfileKey, language: string): QueryPublicationProfileArgs {
  // Exactly one key mode: the server answers BAD_PROFILE_KEY to a mix.
  const vars: QueryPublicationProfileArgs = { language };
  if ('publisherId' in key) {
    vars.newsPublisherId = key.publisherId;
  } else {
    vars.name = key.rawName;
    if (key.countryCode) vars.countryCode = key.countryCode;
  }
  return vars;
}

/** The network half of the default ports. Exported for tests. */
async function fetchPublicationProfile(
  key: PublicationProfileKey,
  appLanguage: string,
): Promise<PublicationProfile | null> {
  // Required here, not at the top: Apollo and the language map pull in the
  // database and endpoint config, which the hook's own tests must not load.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const client = (require('@/lib/apollo-client') as typeof import('@/lib/apollo-client')).default;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { serverLocaleFor } = require('@/lib/publication-display-service') as typeof import('@/lib/publication-display-service');
  const variables = profileVariables(key, serverLocaleFor(appLanguage));
  const run = (query: typeof PUBLICATION_PROFILE) =>
    client.query<{ publicationProfile: unknown }>({
      query,
      variables,
      fetchPolicy: 'no-cache',
      // Not the feed sync: a failure must never paint "sync failed". A server
      // without the query answers GRAPHQL_VALIDATION_FAILED, which is handled
      // below (unsupported), so it is a breadcrumb, not a Sentry event.
      context: { noSyncStatus: true, expectedErrorCodes: ['GRAPHQL_VALIDATION_FAILED'] },
    });
  const invalid = (err: unknown) => graphQLErrorCodes(err).includes('GRAPHQL_VALIDATION_FAILED');
  if (!scoreUnsupportedThisSession) {
    try {
      const { data } = await run(PUBLICATION_PROFILE);
      return toPublicationProfile(data?.publicationProfile, true);
    } catch (err) {
      if (!invalid(err)) throw err;
      scoreUnsupportedThisSession = true;
      logger.info('[publication-profile] server has no readingScore; asking without it this session');
    }
  }
  try {
    const { data } = await run(PUBLICATION_PROFILE_LEGACY);
    return toPublicationProfile(data?.publicationProfile, false);
  } catch (err) {
    if (invalid(err)) throw new PublicationProfileUnsupportedError();
    throw err;
  }
}

const defaultPublicationProfilePorts: PublicationProfilePorts = {
  fetch: fetchPublicationProfile,
  isOffline: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useNetworkStore } = require('@/lib/stores/network-store') as typeof import('@/lib/stores/network-store');
    return useNetworkStore.getState().isConnected === false;
  },
  onReconnect: (listener) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useNetworkStore } = require('@/lib/stores/network-store') as typeof import('@/lib/stores/network-store');
    return useNetworkStore.subscribe((s, prev) => {
      if (s.isConnected === true && prev.isConnected === false) listener();
    });
  },
};

/** Session flag: set by the first unsupported answer, never persisted. */
let unsupportedThisSession = false;
/** Session flag: the server has `publicationProfile` but not `readingScore`. */
let scoreUnsupportedThisSession = false;

/** Test seam. */
export function __resetPublicationProfileSession(): void {
  unsupportedThisSession = false;
  scoreUnsupportedThisSession = false;
  criteriaLatched = false;
  criteriaAnswers.clear();
  criteriaSettled.clear();
}

function isUnsupported(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { unsupported?: unknown }).unsupported === true;
}

function keyParts(key: PublicationProfileKey | null | undefined): [string, string, string] {
  if (!key) return ['', '', ''];
  if ('publisherId' in key) return [key.publisherId ?? '', '', ''];
  return ['', (key.rawName ?? '').trim(), (key.countryCode ?? '').trim()];
}

/**
 * The hook factory, so tests can pass their own ports. The app uses
 * {@link usePublicationProfile}.
 */
function makeUsePublicationProfile(ports: PublicationProfilePorts) {
  return function usePublicationProfileWith(
    key: PublicationProfileKey | null | undefined,
  ): PublicationProfileResult {
    const { i18n } = useTranslation();
    const appLanguage = i18n?.language ?? 'en';
    const [publisherId, rawName, countryCode] = keyParts(key);
    const [state, setState] = useState<PublicationProfileState>('loading');
    const [profile, setProfile] = useState<PublicationProfile | null>(null);
    const [attempt, setAttempt] = useState(0);
    const requestRef = useRef(0);

    useEffect(() => {
      const request = ++requestRef.current;
      const settle = (next: PublicationProfileState, value: PublicationProfile | null = null) => {
        if (requestRef.current !== request) return; // a newer key or retry owns the state
        setProfile(value);
        setState(next);
      };
      if (!publisherId && !rawName) {
        settle('notFound');
        return;
      }
      if (!publisherId && !countryCode) {
        // A raw name alone cannot resolve: the server requires name AND
        // countryCode (or a newsPublisherId), and answers BAD_PROFILE_KEY to a
        // name-only key. Don't fire a doomed request; show what the entry point
        // knew (same degrade as an empty key).
        settle('notFound');
        return;
      }
      if (unsupportedThisSession) {
        settle('unsupported');
        return;
      }
      if (ports.isOffline()) {
        settle('offline');
        return;
      }
      setState('loading');
      const k: PublicationProfileKey = publisherId ? { publisherId } : { rawName, countryCode };
      ports
        .fetch(k, appLanguage)
        .then((p) => {
          if (p) rememberPublisherSourceNames(p.newsPublisherId, p.sourceNames);
          settle(p ? 'ready' : 'notFound', p);
        })
        .catch((err: unknown) => {
          if (isUnsupported(err)) {
            if (!unsupportedThisSession) {
              unsupportedThisSession = true;
              logger.info('[publication-profile] server has no publicationProfile; entry-point data this session');
            }
            settle('unsupported');
            return;
          }
          // The Apollo error link already reported it; the page shows the state.
          settle(ports.isOffline() ? 'offline' : 'error');
        });
    }, [publisherId, rawName, countryCode, appLanguage, attempt]);

    // Offline is left by itself when the link comes back.
    useEffect(() => {
      if (state !== 'offline') return;
      return ports.onReconnect(() => setAttempt((a) => a + 1));
    }, [state]);

    const retry = useCallback(() => setAttempt((a) => a + 1), []);
    return { state, profile, retry, scoreLatched: scoreUnsupportedThisSession };
  };
}

/**
 * What the publication page knows about the publication it was opened for.
 * Pass `{ publisherId }` when the entry point has it, else
 * `{ rawName, countryCode }` exactly as the feed row carries them.
 */
export const usePublicationProfile = makeUsePublicationProfile(defaultPublicationProfilePorts);

// ---------------------------------------------------------------------------
// Reading criteria: the reading check's score per criterion, read by the
// article page (a translation warning) and the publication page. A SEPARATE
// document, so the profile's fallback chain above never changes for it. Only
// Mera's own server has the field: an older server or a pod on the public data
// server answers GRAPHQL_VALIDATION_FAILED, and a pod refuses an operation it
// does not list with NOT_ALLOWED. Either latches the document off for the
// session. Answers are kept in memory per publication for the session, so
// reopening articles costs nothing; a failed request is not kept.
// ---------------------------------------------------------------------------

/** A score 0..100 per criterion, null when the check did not rate it. */
export interface PublicationReadingCriteria {
  popups: number | null;
  ads: number | null;
  paywall: number | null;
  structure: number | null;
  translation: number | null;
}

export interface PublicationReadingCriteriaAnswer {
  newsPublisherId: string;
  /** Null when the publication has no rated check. */
  criteria: PublicationReadingCriteria | null;
}

// shortcut: the call form keeps this out of check:schema, because the installed client neither lists
// PublicationReadingCriteria nor can mark a host news operation as private (readingCriteria is in schema.gql,
// not news-schema.gql); switch to the tag form once the client pin carries both.
const PUBLICATION_READING_CRITERIA = gql(`
  query PublicationReadingCriteria(
    $newsPublisherId: ID
    $name: String
    $countryCode: String
    $language: String
  ) {
    publicationProfile(
      newsPublisherId: $newsPublisherId
      name: $name
      countryCode: $countryCode
      language: $language
    ) {
      newsPublisherId
      readingCriteria {
        popups
        ads
        paywall
        structure
        translation
      }
    }
  }
`);

/** Session latch: this server or pod does not answer the document. */
let criteriaLatched = false;
/** Session cache per publication key, the request itself, so concurrent asks share it. */
const criteriaAnswers = new Map<string, Promise<PublicationReadingCriteriaAnswer | null>>();
/** The same answers once settled, so a publication already answered renders on its first frame. */
const criteriaSettled = new Map<string, PublicationReadingCriteriaAnswer | null>();

/** One key per publication; null for a key the server cannot resolve (a name without a country). */
function criteriaKeyOf(key: PublicationProfileKey | null | undefined): string | null {
  const [publisherId, rawName, countryCode] = keyParts(key);
  if (publisherId) return `id:${publisherId}`;
  return rawName && countryCode ? `name:${countryCode}:${rawName}` : null;
}

function toReadingCriteriaAnswer(raw: unknown): PublicationReadingCriteriaAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.newsPublisherId);
  if (!id) return null;
  const c = r.readingCriteria;
  if (!c || typeof c !== 'object') return { newsPublisherId: id, criteria: null };
  const v = c as Record<string, unknown>;
  return {
    newsPublisherId: id,
    criteria: {
      popups: scoreOf(v.popups),
      ads: scoreOf(v.ads),
      paywall: scoreOf(v.paywall),
      structure: scoreOf(v.structure),
      translation: scoreOf(v.translation),
    },
  };
}

/**
 * The reading criteria for one publication, or null (not found, latched,
 * failed, or a name without a country). Never rejects. Exported for tests.
 */
export function fetchPublicationReadingCriteria(
  key: PublicationProfileKey | null | undefined,
): Promise<PublicationReadingCriteriaAnswer | null> {
  const cacheKey = criteriaKeyOf(key);
  if (!cacheKey || !key || criteriaLatched) return Promise.resolve(null);
  const known = criteriaAnswers.get(cacheKey);
  if (known) return known;
  // Required here, not at the top: Apollo pulls in the database and endpoint config.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const client = (require('@/lib/apollo-client') as typeof import('@/lib/apollo-client')).default;
  // The criteria do not depend on the language, so none is sent and the cache ignores it.
  const variables: QueryPublicationProfileArgs =
    'publisherId' in key ? { newsPublisherId: key.publisherId } : { name: key.rawName, countryCode: key.countryCode };
  const answer = client
    .query<{ publicationProfile: unknown }>({
      query: PUBLICATION_READING_CRITERIA,
      variables,
      fetchPolicy: 'no-cache',
      // Both codes mean "not here" and are handled below: a breadcrumb, never a Sentry event.
      context: { noSyncStatus: true, expectedErrorCodes: ['GRAPHQL_VALIDATION_FAILED', 'NOT_ALLOWED'] },
    })
    .then(({ data }) => {
      const value = toReadingCriteriaAnswer(data?.publicationProfile);
      criteriaSettled.set(cacheKey, value);
      return value;
    })
    .catch((err: unknown) => {
      criteriaAnswers.delete(cacheKey); // a later open asks again
      const codes = graphQLErrorCodes(err);
      if (codes.includes('GRAPHQL_VALIDATION_FAILED') || codes.includes('NOT_ALLOWED')) {
        criteriaLatched = true;
        logger.info('[publication-profile] server has no readingCriteria; not asking this session');
      }
      return null;
    });
  criteriaAnswers.set(cacheKey, answer);
  return answer;
}

export interface PublicationReadingCriteriaPorts {
  fetch(key: PublicationProfileKey): Promise<PublicationReadingCriteriaAnswer | null>;
  /** True only when the device link is known to be down. */
  isOffline(): boolean;
  /** Calls back when the link comes back; returns the unsubscribe. */
  onReconnect(listener: () => void): () => void;
}

export interface PublicationReadingCriteriaResult {
  answer: PublicationReadingCriteriaAnswer | null;
  /** The key resolves and the session was not latched when this mount first saw it: an answer is known
   *  or may still come. It stays true for the mount whose own request trips the latch. */
  mayAnswer: boolean;
}

/** The hook factory, so tests can pass their own ports. The app uses {@link usePublicationReadingCriteria}. */
function makeUsePublicationReadingCriteria(ports: PublicationReadingCriteriaPorts) {
  return function usePublicationReadingCriteriaWith(
    key: PublicationProfileKey | null | undefined,
  ): PublicationReadingCriteriaResult {
    const [publisherId, rawName, countryCode] = keyParts(key);
    const cacheKey = criteriaKeyOf(key);
    const [answer, setAnswer] = useState<{ key: string; value: PublicationReadingCriteriaAnswer | null } | null>(null);
    const [attempt, setAttempt] = useState(0);
    // The latch as it stood when this key was first seen: a reserve drawn before this request tripped it
    // stays for the mount, so nothing below moves. Only a key first seen after the latch may not answer.
    const [seen, setSeen] = useState({ key: cacheKey, latched: criteriaLatched });
    if (seen.key !== cacheKey) setSeen({ key: cacheKey, latched: criteriaLatched });
    const latched = seen.key === cacheKey ? seen.latched : criteriaLatched;

    useEffect(() => {
      if (!cacheKey) return;
      // Offline: ask again when the link comes back.
      if (ports.isOffline()) return ports.onReconnect(() => setAttempt((a) => a + 1));
      let live = true;
      ports
        .fetch(publisherId ? { publisherId } : { rawName, countryCode })
        .then((value) => {
          if (live) setAnswer({ key: cacheKey, value });
        })
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [cacheKey, publisherId, rawName, countryCode, attempt]);

    // An answer for an earlier key is never shown for this one; a settled one shows before the effect runs.
    const value = answer && answer.key === cacheKey ? answer.value : cacheKey ? (criteriaSettled.get(cacheKey) ?? null) : null;
    return { answer: value, mayAnswer: cacheKey != null && !latched };
  };
}

/**
 * The reading check's criteria for one publication: `answer` is null until
 * known (and when it has none, the server lacks the field, or the device is
 * offline). A null key asks nothing.
 */
export const usePublicationReadingCriteria = makeUsePublicationReadingCriteria({
  fetch: fetchPublicationReadingCriteria,
  isOffline: defaultPublicationProfilePorts.isOffline,
  onReconnect: defaultPublicationProfilePorts.onReconnect,
});
