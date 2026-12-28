// The in-app browser's stored state (kept sites, last visits, cookie levels, the resume record) and
// the open/close rules over it. Which site is starred is the client's `site-keep`; how long the others
// stay is decided here. The settings service reaches the database, so it is required at call time.

import { normPublicationName } from '@/lib/algorithms/geo-language-priority';
import {
  BROWSER_COOKIE_SITE_MODES_KEY,
  BROWSER_KEPT_SITES_KEY,
  BROWSER_RESUME_KEY,
  containerFor,
  parseCookieSiteModes,
  parseKeptSites,
  parseResume,
  reconcile,
  serializeCookieSiteModes,
  serializeKeptSites,
  serializeResume,
  settleProvisional,
  type BrowserResume,
  type KeepKind,
  type CookieMode,
  type KeptSites,
} from '@/lib/browser/site-keep';

type Settings = typeof import('@/lib/database/services/setting-service');
const settings = () => require('@/lib/database/services/setting-service') as Settings;
type Browser = typeof import('mera-news-browser');
const browser = (): Browser | null => {
  try {
    return require('mera-news-browser') as Browser;
  } catch {
    return null; // an older binary has no native module
  }
};

export const loadKeptSites = async (): Promise<KeptSites> => parseKeptSites(await settings().getSetting(BROWSER_KEPT_SITES_KEY));
const saveKeptSites = (k: KeptSites) => settings().setSetting(BROWSER_KEPT_SITES_KEY, serializeKeptSites(k));

export const loadSiteModes = async () => parseCookieSiteModes(await settings().getSetting(BROWSER_COOKIE_SITE_MODES_KEY));
/** `null` returns the site to the default. */
export async function saveSiteMode(siteKey: string, mode: CookieMode | null): Promise<void> {
  const all = await loadSiteModes();
  if (mode === null) delete all[siteKey];
  else all[siteKey] = mode;
  await settings().setSetting(BROWSER_COOKIE_SITE_MODES_KEY, serializeCookieSiteModes(all));
}

export async function loadResume(): Promise<BrowserResume | null> {
  return parseResume(await settings().getSetting(BROWSER_RESUME_KEY));
}
export const saveResume = (r: BrowserResume) => settings().setSetting(BROWSER_RESUME_KEY, serializeResume(r));
export const clearResume = () => settings().setSetting(BROWSER_RESUME_KEY, '');

interface SiteArgs {
  siteKey: string;
  publicationName?: string | null;
  /** Normalized preferredPublications; must have loaded. */
  starred: ReadonlySet<string>;
}

/** 'visited': an unstarred site, whose data goes `VISIT_KEEP_MS` after the last visit. */
export type SiteKind = KeepKind | 'visited';

export const BROWSER_SITE_VISITS_KEY = 'browser_site_visits';
export const VISIT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** Unstarred sites that keep data; the ones visited longest ago go first. */
export const MAX_VISITED_SITES = 50;

/** Last visit, and the normalized publications the site was opened for: starring one later keeps the site. */
type SiteVisits = Record<string, { at: number; names: string[] }>;

function parseVisits(raw: string | null): SiteVisits {
  const out: SiteVisits = {};
  try {
    for (const [site, v] of Object.entries((JSON.parse(raw || '{}') ?? {}) as Record<string, Partial<SiteVisits[string]> | null>)) {
      if (typeof v?.at === 'number' && Array.isArray(v.names)) out[site] = { at: v.at, names: v.names.filter((n) => typeof n === 'string') };
    }
  } catch {}
  return out;
}

// Read once and kept in memory: an open waits for no extra read, and two changes cannot overwrite each other.
let visits: Promise<SiteVisits> | null = null;
function loadVisits(): Promise<SiteVisits> {
  visits ??= settings()
    .getSetting(BROWSER_SITE_VISITS_KEY)
    .then(parseVisits)
    .catch((err) => {
      visits = null;
      throw err;
    });
  return visits;
}
/** Saves the copy in memory now, so work begun before a reset cannot write the old one back. */
const saveVisits = async () => settings().setSetting(BROWSER_SITE_VISITS_KEY, JSON.stringify(await loadVisits()));
/** The row went with the database (sign-out, account switch). */
export const resetSiteVisits = (): void => void (visits = null);

/** False on a phone that cannot keep sites apart: no visits are recorded there. */
const keepsVisits = () => browser()?.capabilities().siteContainers ?? false;

let openSites: string[] = []; // one entry per open browser

/** Decide the container for an open, and remember the site. Pair each call with a `settleOnClose`. */
export async function chooseContainer(a: SiteArgs & { purpose?: 'read' | 'subscribe' }, now = Date.now()): Promise<SiteKind> {
  openSites.push(a.siteKey);
  await sweepOnBoot();
  const kept = await loadKeptSites();
  const { kind, nextKept } = containerFor({ ...a, kept });
  if (kind === 'kept' && nextKept !== kept && JSON.stringify(nextKept) !== JSON.stringify(kept)) await saveKeptSites(nextKept);
  if (!keepsVisits()) return kind;
  const all = await loadVisits();
  const last = all[a.siteKey];
  const starredNames = nextKept[a.siteKey];
  const openElsewhere = openSites.filter((s) => s === a.siteKey).length > 1;
  // An app left running for days sweeps nothing, so a site past its time is emptied before it is used.
  if (last && !starredNames && !openElsewhere && now - last.at > VISIT_KEEP_MS) await browser()?.wipeSite(a.siteKey);
  const name = normPublicationName(a.publicationName);
  all[a.siteKey] = { at: now, names: [...new Set([...(last?.names ?? []), ...(starredNames ?? []), ...(name ? [name] : [])])] };
  void saveVisits().catch(() => {}); // the page does not wait for it
  return kind === 'kept' ? 'kept' : 'visited';
}

/**
 * On close the site's 7 days start again, unless its data was deleted meanwhile (then nothing is recorded).
 *
 * A phone that cannot keep sites apart still settles a provisional (subscribe) site: kept if it got
 * starred meanwhile, else recorded under its publication, because the reader may still answer "Did you
 * subscribe?": the next reconcile wipes it if they did not.
 */
export async function settleOnClose(a: SiteArgs & { kind?: SiteKind }, now = Date.now()): Promise<void> {
  const i = openSites.indexOf(a.siteKey);
  if (i >= 0) openSites.splice(i, 1);
  if (keepsVisits()) {
    const visit = (await loadVisits())[a.siteKey];
    // An ephemeral page is the fallback after a failed open: the site itself was not visited.
    if (!visit || a.kind === 'ephemeral') return;
    visit.at = now;
    return void (await saveVisits());
  }
  if (a.kind !== 'provisional') return;
  const kept = await loadKeptSites();
  const r = settleProvisional({ ...a, kept });
  if (r.kind === 'kept') return void (await saveKeptSites(r.nextKept));
  const name = normPublicationName(a.publicationName);
  if (!name) return void (await browser()?.wipeSite(a.siteKey));
  await saveKeptSites({ ...kept, [a.siteKey]: [...(kept[a.siteKey] ?? []).filter((n) => n !== name), name] });
}

/**
 * After the starred set changed. Never call before the set has loaded. An unstarred site keeps its data
 * until 7 days after its last visit, and a visited site whose publication got starred stops expiring.
 * A phone that cannot keep sites apart wipes the unstarred ones at once; those are returned.
 */
export async function reconcileKept(starred: ReadonlySet<string>, now = Date.now()): Promise<string[]> {
  const kept = await loadKeptSites();
  const { wipe, nextKept } = reconcile(starred, kept);
  if (keepsVisits()) {
    const all = await loadVisits();
    // Kept before visits were recorded: its 7 days start now.
    const undated = wipe.filter((site) => !all[site]);
    for (const site of undated) all[site] = { at: now, names: kept[site] };
    if (undated.length > 0) await saveVisits();
    const promoted = Object.entries(all).filter(([site, v]) => !nextKept[site] && v.names.some((n) => starred.has(n)));
    for (const [site, v] of promoted) nextKept[site] = v.names.filter((n) => starred.has(n));
    if (wipe.length + promoted.length > 0) await saveKeptSites(nextKept);
    return [];
  }
  if (wipe.length === 0) return [];
  await saveKeptSites(nextKept);
  const b = browser();
  for (const key of wipe) await b?.wipeSite(key);
  return wipe;
}

let swept: Promise<unknown> | null = null;
/** Tests only: a launch is once per process, so a test starts a new one. */
export const resetSweepForTest = (): void => {
  swept = null;
  openSites = [];
  resetSiteVisits();
};

/** Drops the visits past their time or over the cap, and returns the sites that stay. */
async function expireVisits(kept: KeptSites, resuming: string[], now: number): Promise<string[]> {
  const all = await loadVisits();
  const before = JSON.stringify(all);
  // A time in the future means the clock was moved back: count it as now. So does a page about to reopen.
  for (const [site, v] of Object.entries(all)) if (v.at > now || resuming.includes(site)) v.at = now;
  // shortcut: the cap holds at launch only, so one long run can pass 50 until then; check on open if storage ever matters.
  Object.keys(all)
    .filter((site) => !kept[site])
    .sort((x, y) => all[y].at - all[x].at)
    .forEach((site, i) => {
      if (i >= MAX_VISITED_SITES || now - all[site].at > VISIT_KEEP_MS) delete all[site];
    });
  if (JSON.stringify(all) !== before) await saveVisits();
  return Object.keys(all);
}

/** Once per launch; a browser that opens meanwhile waits for it (see `chooseContainer`). */
export function sweepOnBoot(now = Date.now()): Promise<unknown> {
  if (swept) return swept;
  const b = browser();
  // A page left for a payment is reopened by `resumeOnBoot` in the same store, so its site is not swept.
  const keep = async () => {
    const r = await loadResume().catch(() => null);
    const resuming = r && r.at <= now && now - r.at <= RESUME_MAX_AGE_MS ? [r.siteKey] : [];
    const kept = await loadKeptSites();
    return [...new Set([...Object.keys(kept), ...(keepsVisits() ? await expireVisits(kept, resuming, now) : []), ...resuming])];
  };
  swept = b?.isBrowserAvailable() ? keep().then((k) => b.sweep(k)).catch(() => {}) : Promise.resolve();
  return swept;
}

export async function deleteAllSiteData(): Promise<void> {
  await browser()?.wipeAll();
  await saveKeptSites({});
  visits = Promise.resolve({});
  await saveVisits();
  // These two name the sites the reader visited, so "delete all" takes them too.
  await settings().setSetting(BROWSER_COOKIE_SITE_MODES_KEY, '{}');
  await clearResume();
}

/** Every site with a cookie choice or data on the phone (Settings > Browser's site list). `kept`: it never expires. */
export async function listBrowserSites(): Promise<{ siteKey: string; mode: CookieMode | null; kept: boolean }[]> {
  const [modes, kept, visited] = await Promise.all([loadSiteModes(), loadKeptSites(), loadVisits()]);
  return [...new Set([...Object.keys(modes), ...Object.keys(kept), ...Object.keys(visited)])]
    .sort()
    .map((siteKey) => ({ siteKey, mode: modes[siteKey] ?? null, kept: siteKey in kept }));
}

/** After one site's data was wiped: it leaves the visited list. */
export async function dropVisit(siteKey: string): Promise<void> {
  const all = await loadVisits();
  if (!all[siteKey]) return;
  delete all[siteKey];
  await saveVisits();
}

/**
 * One site's twin of `deleteAllSiteData`: its data, its cookie choice, its visit and its kept entry. A
 * still-starred publication's site is kept again on its next open (`containerFor`).
 */
export async function forgetSite(siteKey: string): Promise<void> {
  await browser()?.wipeSite(siteKey);
  await saveSiteMode(siteKey, null);
  await dropVisit(siteKey);
  const kept = await loadKeptSites();
  if (siteKey in kept) {
    const { [siteKey]: _gone, ...rest } = kept;
    await saveKeptSites(rest);
  }
}

export const RESUME_MAX_AGE_MS = 30 * 60 * 1000;

/**
 * Cold start after a payment handoff killed the app: reopen the page the reader left, once.
 * The record is cleared first, so a failure can never loop. Returns whether a page was opened.
 */
export async function resumeOnBoot(now = Date.now()): Promise<boolean> {
  const r = await loadResume().catch(() => null);
  await clearResume().catch(() => {});
  if (!r || now - r.at > RESUME_MAX_AGE_MS || r.at > now) return false;
  const { openPublisherSite } = require('@/lib/browser/open-site') as typeof import('@/lib/browser/open-site');
  // The stored name and purpose make the keep rule pick the same site container.
  void openPublisherSite({ url: r.url, publicationName: r.publicationName, noReferrer: true, purpose: r.purpose }).catch(() => {});
  return true;
}
