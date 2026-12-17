// The in-app browser's stored state (kept sites, cookie levels, the resume record) and the
// open/close rules over it. The keep rule itself is the client's `site-keep`; this file only
// loads, saves and wipes. The settings service reaches the database, so it is required at call time.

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

/** Decide the container for an open, and remember a newly kept site. */
export async function chooseContainer(a: SiteArgs & { purpose?: 'read' | 'subscribe' }): Promise<KeepKind> {
  await sweepOnBoot();
  const kept = await loadKeptSites();
  const { kind, nextKept } = containerFor({ ...a, kept });
  if (kind === 'kept' && nextKept !== kept && JSON.stringify(nextKept) !== JSON.stringify(kept)) await saveKeptSites(nextKept);
  return kind;
}

/**
 * On close: a provisional site is kept if it got starred meanwhile. Otherwise it stays recorded
 * under its publication, because the reader may still answer "Did you subscribe?": the next
 * reconcile (a starred-set change, or the first load of the next launch) wipes it if they did not.
 */
export async function settleOnClose(a: SiteArgs & { kind: KeepKind }): Promise<void> {
  if (a.kind !== 'provisional') return;
  const kept = await loadKeptSites();
  const r = settleProvisional({ ...a, kept });
  if (r.kind === 'kept') return void (await saveKeptSites(r.nextKept));
  const name = normPublicationName(a.publicationName);
  if (!name) return void (await browser()?.wipeSite(a.siteKey));
  await saveKeptSites({ ...kept, [a.siteKey]: [...(kept[a.siteKey] ?? []).filter((n) => n !== name), name] });
}

/** After the starred set changed: wipe sites no longer starred. Never call before the set has loaded. */
export async function reconcileKept(starred: ReadonlySet<string>): Promise<string[]> {
  const kept = await loadKeptSites();
  const { wipe, nextKept } = reconcile(starred, kept);
  if (wipe.length === 0) return [];
  await saveKeptSites(nextKept);
  const b = browser();
  for (const key of wipe) await b?.wipeSite(key);
  return wipe;
}

let swept: Promise<unknown> | null = null;
/** Tests only: a launch is once per process, so a test starts a new one. */
export const resetSweepForTest = (): void => void (swept = null);

/** Once per launch; a browser that opens meanwhile waits for it (see `chooseContainer`). */
export function sweepOnBoot(now = Date.now()): Promise<unknown> {
  if (swept) return swept;
  const b = browser();
  // A page left for a payment is reopened by `resumeOnBoot` in the same store, so its site is not swept.
  const keep = async () => {
    const r = await loadResume().catch(() => null);
    const resuming = r && r.at <= now && now - r.at <= RESUME_MAX_AGE_MS ? [r.siteKey] : [];
    return [...Object.keys(await loadKeptSites()), ...resuming];
  };
  swept = b?.isBrowserAvailable() ? keep().then((k) => b.sweep(k)).catch(() => {}) : Promise.resolve();
  return swept;
}

export async function deleteAllSiteData(): Promise<void> {
  await browser()?.wipeAll();
  await saveKeptSites({});
  // These two name the sites the reader visited, so "delete all" takes them too.
  await settings().setSetting(BROWSER_COOKIE_SITE_MODES_KEY, '{}');
  await clearResume();
}

/** Every site with a cookie choice or kept data (Settings > Browser's site list). */
export async function listBrowserSites(): Promise<{ siteKey: string; mode: CookieMode | null; kept: boolean }[]> {
  const [modes, kept] = await Promise.all([loadSiteModes(), loadKeptSites()]);
  return [...new Set([...Object.keys(modes), ...Object.keys(kept)])]
    .sort()
    .map((siteKey) => ({ siteKey, mode: modes[siteKey] ?? null, kept: siteKey in kept }));
}

/**
 * One site's twin of `deleteAllSiteData`: its data, its cookie choice and its kept entry. A
 * still-starred publication's site is kept again on its next open (`containerFor`).
 */
export async function forgetSite(siteKey: string): Promise<void> {
  await browser()?.wipeSite(siteKey);
  await saveSiteMode(siteKey, null);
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
