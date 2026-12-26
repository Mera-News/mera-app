// The outlets the "I read" step offers as masthead rows: up to 8 news publications then up to 4
// government ones from the home country picked in the country step, starred and app-language ones
// first (Mera News translates the rest). Nothing is stored; a resume rebuilds it. `orderOutlets` is
// Explore's suggestions, which stay in the app language.
import { useEffect, useMemo, useState } from 'react';

import {
    normalizePrefName,
    publisherPrefNames,
    resolvePrefLevel,
    type PrefRowLike,
} from '@/lib/algorithms/publication-pref-level';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { getActive as getActivePrefs } from '@/lib/database/services/publication-preference-service';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import { useOnReconnect } from './use-on-reconnect';

export const OUTLET_CAP = 12;
const NEWS_CAP = 8;
const GOVERNMENT_CAP = 4;
// shortcut: one A to Z page. A country with more publishers (US, ~2000) is picked from its first 300
// names until the server orders them (.state/wave-dec22/trusted-publications-server.md).
const FILL_PAGE = 300;

export type Outlet = { id: string; name: string; countryCode: string };

const outletOf = (p: { _id: string; name: string; country_code: string }): Outlet => ({
  id: p._id,
  name: p.name,
  countryCode: p.country_code,
});

const publishesIn = (p: NewsPublisher, languageBase: string | null) =>
  !languageBase ||
  p.publicationSources.some(
    (s) =>
      baseLang(s.feed_language_code ?? s.detected_language_code) === languageBase ||
      baseLang(s.detected_language_code) === languageBase,
  );

/** (1) the seen publishers that resolve to a known publisher, then (2) the country fill, no duplicates, capped. */
export function orderOutlets(
  names: readonly string[],
  known: ReadonlyMap<string, Outlet>,
  fill: readonly NewsPublisher[],
  languageBase: string | null,
): Outlet[] {
  const out: Outlet[] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();
  const add = (o: Outlet) => {
    const key = normalizePrefName(o.name);
    if (ids.has(o.id) || keys.has(key)) return;
    ids.add(o.id);
    keys.add(key);
    out.push(o);
  };
  for (const name of names) {
    const o = known.get(normalizePrefName(name));
    if (o) add(o);
  }
  for (const p of fill) if (publishesIn(p, languageBase)) add(outletOf(p));
  return out.slice(0, OUTLET_CAP);
}

const isGovernment = (p: NewsPublisher) => {
    const type = p.publicationSources.find((s) => s.publication_type)?.publication_type;
    return type === 'government' || type === 'regulator';
};

function pickOutlets(fill: readonly NewsPublisher[], languageBase: string | null, prefs: readonly PrefRowLike[]): Outlet[] {
    const starred = (p: NewsPublisher) =>
        resolvePrefLevel(prefs, publisherPrefNames(p.publicationSources.map((s) => s.publication_name), [], p.name)) === 'prioritised';
    const rank = (p: NewsPublisher) => (starred(p) ? 2 : 0) + (publishesIn(p, languageBase) ? 1 : 0);
    const seen = new Set<string>();
    const ranked = fill
        .map((p) => [rank(p), p] as const)
        .sort((a, b) => b[0] - a[0])
        .map(([, p]) => p)
        .filter((p) => {
            const key = normalizePrefName(p.name);
            return !seen.has(key) && !!seen.add(key);
        });
    return [
        ...ranked.filter((p) => !isGovernment(p)).slice(0, NEWS_CAP),
        ...ranked.filter(isGovernment).slice(0, GOVERNMENT_CAP),
    ].map(outletOf);
}

/** The home country's publishers, and whether the list is still on its way (the step holds their place). */
export function useOutlets(country: string): { outlets: Outlet[]; all: Outlet[]; loading: boolean; failed: boolean; retry: () => void } {
  const appLanguage = useAppLanguage();
  const languageBase = baseLang(appLanguage);
  const [fill, setFill] = useState<readonly NewsPublisher[]>([]);
  // Read once with the list, so a star tapped here never reorders the rows under the finger.
  const [prefs, setPrefs] = useState<readonly PrefRowLike[]>([]);
  const [filled, setFilled] = useState(!country);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setFailed(false);
    setFilled(false);
    setAttempt((n) => n + 1);
  };
  useOnReconnect(failed, retry);

  useEffect(() => {
    if (!country) return undefined;
    let live = true;
    const code = country.length === 2 ? (alpha2ToAlpha3(country) ?? country) : country;
    Promise.all([
      SourceService.getNewsPublishers({ countryCode: code, first: FILL_PAGE }),
      getActivePrefs().catch(() => []),
    ])
      .then(([res, rows]) => {
        if (!live) return;
        setPrefs(rows);
        setFill(res.newsPublishers);
      })
      .catch((error) => {
        logger.warn('[onboarding] outlets not loaded', { error: String(error) });
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setFilled(true);
      });
    return () => {
      live = false;
    };
  }, [country, attempt]);

  const outlets = useMemo(() => pickOutlets(fill, languageBase, prefs), [fill, languageBase, prefs]);
  const all = useMemo(() => fill.map(outletOf), [fill]);
  return { outlets, all, loading: !filled, failed, retry };
}
