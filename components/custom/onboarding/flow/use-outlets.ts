// The outlets the "I read" step offers as masthead rows: the publishers of the home country the
// reader picked in the country step that publish in the app language, at most 12. Nothing is
// stored; a resume rebuilds it. `orderOutlets` is shared with Explore's suggestions.
import { useEffect, useMemo, useState } from 'react';

import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

export const OUTLET_CAP = 12;
/** Enough to find 12 in the reader's language after the filter. */
const FILL_PAGE = 40;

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

/** The home country's publishers in the app language, and whether the list is still on its way (the step holds their place). */
export function useOutlets(country: string): { outlets: Outlet[]; loading: boolean } {
  const appLanguage = useAppLanguage();
  const languageBase = baseLang(appLanguage);
  const [fill, setFill] = useState<readonly NewsPublisher[]>([]);
  const [filled, setFilled] = useState(!country);

  useEffect(() => {
    if (!country) return undefined;
    let live = true;
    const code = country.length === 2 ? (alpha2ToAlpha3(country) ?? country) : country;
    SourceService.getNewsPublishers({ countryCode: code, first: FILL_PAGE })
      .then((res) => {
        if (live) setFill(res.newsPublishers);
      })
      .catch((error) => logger.warn('[onboarding] outlets not loaded', { error: String(error) }))
      .finally(() => {
        if (live) setFilled(true);
      });
    return () => {
      live = false;
    };
  }, [country]);

  const outlets = useMemo(() => orderOutlets([], new Map(), fill, languageBase), [fill, languageBase]);
  return { outlets, loading: !filled };
}
