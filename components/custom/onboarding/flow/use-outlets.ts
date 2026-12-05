// The outlets the "I read" step offers as masthead rows: first the publishers already seen during
// onboarding (headlines, follow and fact rows) that publish in the reader's language, then a fill from
// the home country's publishers, at most 12. Nothing is stored; a resume rebuilds it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { normalizePrefName } from '@/lib/algorithms/publication-pref-level';
import { baseLang } from '@/lib/algorithms/geo-language-priority';
import { rememberPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { alpha2ToAlpha3 } from '@/lib/explore/scopes';
import type { NewsPublisher } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import { fetchPublicationProfile, PublicationProfileUnsupportedError } from '@/lib/publication-profile-service';
import SourceService from '@/lib/source-service';
import { useAppLanguage } from '@/lib/stores/app-language-store';

import type { OnboardingNews } from './deps';

export const OUTLET_CAP = 12;
/** Enough to find 12 in the reader's language after the filter. */
const FILL_PAGE = 40;

export type Outlet = { id: string; name: string; countryCode: string };
/** A publication name seen on a card, with the country its source publishes from. */
export type Seed = { name: string; country: string | null };

const outletOf = (p: { _id: string; name: string; country_code: string }): Outlet => ({
  id: p._id,
  name: p.name,
  countryCode: p.country_code,
});

/** Publications on the phone's onboarding cards, first-seen order, in the reader's language only. */
export function seedNames(groups: OnboardingNews['groups'], languageBase: string | null): Seed[] {
  const seeds: (Seed & { language: string | null })[] = [];
  for (const g of groups) {
    for (const c of g.cards) {
      if (c.kind === 'headline') {
        const source = c.article.publicationSource;
        if (source?.publication_name)
          seeds.push({ name: source.publication_name, country: source.country_code || null, language: c.article.original_language_code ?? null });
      } else if (c.suggestion.publication_name) {
        seeds.push({ name: c.suggestion.publication_name, country: c.suggestion.country_code, language: c.suggestion.language_code });
      }
    }
  }
  return seeds.filter((s) => baseLang(s.language) === languageBase).map(({ name, country }) => ({ name, country }));
}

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

/** The outlets, and whether the home country's list is still on its way (the step holds their place). */
export function useOutlets(
  country: string,
  news: OnboardingNews,
): { outlets: Outlet[]; loading: boolean } {
  const appLanguage = useAppLanguage();
  const languageBase = baseLang(appLanguage);
  const seeds = useMemo(() => seedNames(news.groups, languageBase), [news.groups, languageBase]);
  const names = useMemo(() => seeds.map((s) => s.name), [seeds]);
  const seedsKey = seeds.map((s) => `${s.name}\t${s.country ?? ''}`).join('\n');
  const [fill, setFill] = useState<readonly NewsPublisher[]>([]);
  // Search only what the fill did not have, so wait until the fill has answered (or failed).
  const [filled, setFilled] = useState(!country);
  // A seen name found by lookup, keyed by its normalized name; a miss is kept as null so it is not asked twice.
  const [found, setFound] = useState<ReadonlyMap<string, Outlet | null>>(new Map());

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

  const mounted = useRef(true);
  // A server without publicationProfile answers every lookup the same way: stop asking.
  const unsupported = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!filled) return;
    const inFill = new Set(fill.map((p) => normalizePrefName(p.name)));
    // One indexed lookup per distinct name, at most the cap per mount.
    const asked = new Set(found.keys());
    for (const line of seedsKey ? seedsKey.split('\n') : []) {
      if (unsupported.current) break;
      const [name, country] = line.split('\t');
      const key = normalizePrefName(name);
      // The profile needs the source's country to find it by name; a card with none cannot resolve.
      if (!country || inFill.has(key) || asked.has(key) || name.trim().length < 2) continue;
      if (asked.size >= OUTLET_CAP) break;
      asked.add(key);
      setFound((m) => new Map(m).set(key, null));
      fetchPublicationProfile({ rawName: name.trim(), countryCode: country }, appLanguage)
        .then((p) => {
          if (!p) return;
          rememberPublisherSourceNames(p.newsPublisherId, p.sourceNames);
          if (mounted.current) setFound((m) => new Map(m).set(key, { id: p.newsPublisherId, name: p.name, countryCode: p.countryCode }));
        })
        .catch((error) => {
          if (error instanceof PublicationProfileUnsupportedError) unsupported.current = true;
          else logger.warn('[onboarding] outlet lookup failed', { error: String(error) });
        });
    }
    // `found` is read for what was already asked; adding it would re-run on every answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedsKey, fill, filled, appLanguage]);

  const outlets = useMemo(() => {
    const known = new Map<string, Outlet>();
    for (const p of fill) known.set(normalizePrefName(p.name), outletOf(p));
    for (const [k, o] of found) if (o) known.set(k, o);
    return orderOutlets(names, known, fill, languageBase);
  }, [names, fill, found, languageBase]);
  return { outlets, loading: !filled };
}
