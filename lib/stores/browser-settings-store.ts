import { create } from 'zustand';
import logger from '@/lib/logger';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  BROWSER_COOKIE_MODE_KEY,
  BROWSER_GPC_KEY,
  BROWSER_PROTECTIONS_KEY,
  BROWSER_TRANSLATION_MODE_KEY,
  PROTECTION_NAMES,
  parseBrowserTranslationMode,
  parseCookieMode,
  parseGpc,
  parseProtections,
  type BrowserTranslationMode,
  type CookieMode,
  type ProtectionName,
  type Protections,
} from '@/lib/browser/site-keep';

interface BrowserSettingsState {
  cookieMode: CookieMode;
  /** Global Privacy Control: ask sites not to sell or share data. Off by default. */
  gpc: boolean;
  /** Safety protections, all on by default. Read when the browser view is built. */
  protections: Protections;
  /** Pages translate in Private cloud (default) or with the phone's models. */
  translationMode: BrowserTranslationMode;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCookieMode: (mode: CookieMode) => void;
  setGpc: (on: boolean) => void;
  setProtection: (name: ProtectionName, on: boolean) => void;
  setTranslationMode: (mode: BrowserTranslationMode) => void;
  /** Back to the default, unhydrated: the rows go with the database. */
  reset: () => void;
}

// A reader who already has a page language on the phone (beyond the app language and English, which
// every reader gets) chose the phone's translation before cloud existed: they keep it (owner).
async function firstTranslationMode(): Promise<BrowserTranslationMode> {
  const { downloadedModels } = require('@/lib/lang-packs') as typeof import('@/lib/lang-packs');
  const appLanguage = (await getSetting('app_language')) ?? 'en';
  // ML Kit codes are bare tags (zh, pt): the app language's model and English are every reader's.
  const required = new Set(['en', primarySubtag(canonicalizeLanguageCode(appLanguage) ?? appLanguage)]);
  return (await downloadedModels()).some((c) => !required.has(c)) ? 'device' : 'cloud';
}

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set, get) => ({
  cookieMode: 'reject',
  gpc: false,
  protections: parseProtections(null),
  translationMode: 'cloud',
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', gpc: false, protections: parseProtections(null), translationMode: 'cloud', hydrated: false }),

  hydrate: async () => {
    try {
      const [mode, gpc, prot, tmode] = await Promise.all([
        getSetting(BROWSER_COOKIE_MODE_KEY),
        getSetting(BROWSER_GPC_KEY),
        getSetting(BROWSER_PROTECTIONS_KEY),
        getSetting(BROWSER_TRANSLATION_MODE_KEY),
      ]);
      let translationMode = parseBrowserTranslationMode(tmode);
      if (translationMode === null) {
        translationMode = await firstTranslationMode().catch((): BrowserTranslationMode => 'cloud');
        await setSetting(BROWSER_TRANSLATION_MODE_KEY, translationMode);
      }
      set({ cookieMode: parseCookieMode(mode), gpc: parseGpc(gpc), protections: parseProtections(prot), translationMode, hydrated: true });
    } catch (err) {
      report(err);
      set({ hydrated: true });
    }
  },

  setCookieMode: (mode) => {
    set({ cookieMode: mode });
    setSetting(BROWSER_COOKIE_MODE_KEY, mode).catch(report);
  },

  setGpc: (on) => {
    set({ gpc: on });
    setSetting(BROWSER_GPC_KEY, String(on)).catch(report);
  },

  setTranslationMode: (mode) => {
    set({ translationMode: mode });
    setSetting(BROWSER_TRANSLATION_MODE_KEY, mode).catch(report);
  },

  // Stored as the names turned off, so a missing row is every protection on.
  setProtection: (name, on) => {
    const protections = { ...get().protections, [name]: on };
    set({ protections });
    const off = Object.fromEntries(PROTECTION_NAMES.filter((n) => !protections[n]).map((n) => [n, false]));
    setSetting(BROWSER_PROTECTIONS_KEY, JSON.stringify(off)).catch(report);
  },
}));
