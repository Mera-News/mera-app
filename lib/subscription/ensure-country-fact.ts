// The app's own home sentence, for the country or the town question 1 was answered with, and every write of
// a home, one after another: a write reads and then writes, so two writers side by side (the trial start,
// question 1, the facts page) would both find no home and write two.
// The town is kept on the phone only: it goes in no log, error or request of ours.
// The data layer is required lazily: it opens the database.
import countries from 'i18n-iso-countries';

import type { ExplorePlace } from '@/lib/explore/browse-places';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';

type Settings = typeof import('@/lib/database/services/setting-service');
const settings = (): Settings => require('@/lib/database/services/setting-service');
const progress = (): typeof import('@/lib/onboarding-data/progress') => require('@/lib/onboarding-data/progress');

const TOWN_KEY = 'onboarding_home_town';

export interface HomeTown {
  /** Its Explore page's id. */
  placeId: string;
  countryCode: string;
  city: string;
  /** "Lives in <town>, <province>, <country>, <bloc>", as the app writes a looked-up home. */
  statement: string;
}

export async function readHomeTown(): Promise<HomeTown | null> {
  try {
    return (JSON.parse((await settings().getSetting(TOWN_KEY)) ?? 'null') as HomeTown) ?? null;
  } catch {
    return null;
  }
}

export function homeTownOf(place: ExplorePlace): HomeTown {
  const { getCountryName } = require('@/lib/algorithms/country-utils') as typeof import('@/lib/algorithms/country-utils');
  const { chainStatement } = require('@/lib/mera-harness/core/fact-normalise') as typeof import('@/lib/mera-harness/core/fact-normalise');
  const { blocFor } = require('@/lib/place-service') as typeof import('@/lib/place-service');
  const { explorePlaceId } = require('@/lib/explore/browse-places') as typeof import('@/lib/explore/browse-places');
  const { namedRegion } = require('@/lib/explore/place-pages') as typeof import('@/lib/explore/place-pages');
  const { city, countryCode, region } = place;
  const statement = chainStatement(city, {
    locality: city,
    admin1: namedRegion(region),
    countryCode,
    // The country as its own sentence names it.
    countryName: getCountryName(countries.alpha2ToAlpha3(countryCode) ?? countryCode),
    bloc: blocFor(countryCode),
  });
  return { placeId: explorePlaceId(place), countryCode, city, statement };
}

/** Question 1's town; null: answered with a country alone. */
export async function writeHomeTown(place: ExplorePlace | null): Promise<void> {
  try {
    if (place) await settings().setSetting(TOWN_KEY, JSON.stringify(homeTownOf(place)));
    else await settings().deleteSetting(TOWN_KEY);
  } catch (error) {
    // The callers report it: the error's own words could carry the town.
    throw new Error(`home town not saved (${(error as Error)?.name})`);
  }
}

/** The app's own sentence for question 1's answer: the town's, else its country's. Null without one. */
export async function answeredHome(code?: string): Promise<string | null> {
  const { getAll } = require('@/lib/database/services/location-service') as typeof import('@/lib/database/services/location-service');
  const { countryFactStatement, isCountryRow } = progress();
  const country = (code ?? (await getAll()).find(isCountryRow)?.countryCode ?? '').trim().toUpperCase();
  if (!country) return null;
  const town = await readHomeTown();
  return town?.countryCode === country ? town.statement : countryFactStatement(country);
}

/** A home the app wrote itself, for this country or for the town answered with. */
export function isAppHome(
  fact: { statement: string; questionnaireAttribute?: string | null },
  country: string | null,
  town: HomeTown | null,
): boolean {
  if (progress().isCountryStepFact(fact, country)) return true;
  return fact.questionnaireAttribute === CANONICAL_LOCATION_KEY && fact.statement === town?.statement;
}

// Home writes, one after another.
let last: Promise<unknown> = Promise.resolve();

/** The longest a write waits for the one before it: a write that never settles must not hold the rest. */
const WAIT_MS = 5_000;

export function inHomeQueue<T>(write: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS)));
  const next = Promise.race([last, limit]).then(() => {
    clearTimeout(timer);
    return write();
  });
  last = next.catch(() => undefined);
  return next;
}

/** The home fact for question 1's answer: added when no home is on file, replaced when it was the app's
 *  sentence for the earlier answer (`previousCode`, `previousTown`). A home the reader gave themselves stays.
 *  A country alone is the client's writer. */
export function ensureCountryFact(code?: string, previousCode?: string | null, previousTown?: string | null): Promise<void> {
  return inHomeQueue(async () => {
    const statement = await answeredHome(code);
    const country = (code: string | null | undefined) => (code ? progress().countryFactStatement(code) : null);
    const town = await readHomeTown();
    if (!previousTown && (!town || statement !== town.statement)) {
      const { saveCountryFact } = require('@/lib/onboarding-data/answers') as typeof import('@/lib/onboarding-data/answers');
      return saveCountryFact(code, previousCode);
    }
    if (!statement) return;
    const { getFacts } = require('@/lib/database/services/fact-service') as typeof import('@/lib/database/services/fact-service');
    const { commitFactChoices } = require('@/lib/chat-tools/fact-commit') as typeof import('@/lib/chat-tools/fact-commit');
    const home = (await getFacts()).find((f) => f.questionnaireAttribute === CANONICAL_LOCATION_KEY);
    if (home?.statement === statement) return;
    if (home && home.statement !== previousTown && home.statement !== country(previousCode)) return;
    await commitFactChoices([
      {
        statement,
        questionnaire: { attribute: CANONICAL_LOCATION_KEY },
        skillId: 'topics/residence',
        ...(home ? { replaces: home.id } : {}),
      },
    ]);
  });
}
