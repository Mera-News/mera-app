import { create } from 'zustand';
import logger from '@/lib/logger';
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
  /** Pages translate at the best quality (default, hybrid) or only with the phone's models. */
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

/**
 * Set once every reader has been moved to the hybrid default (owner): an earlier build wrote
 * 'device' for readers with a page language on the phone, which cannot be told apart from a choice.
 * Once set, the mode is never touched again, so a later On this phone sticks.
 */
export const BROWSER_TRANSLATION_DEFAULT_KEY = 'browser_translation_default_v2';

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set, get) => ({
  cookieMode: 'reject',
  gpc: false,
  protections: parseProtections(null),
  translationMode: 'hybrid',
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', gpc: false, protections: parseProtections(null), translationMode: 'hybrid', hydrated: false }),

  hydrate: async () => {
    try {
      const [mode, gpc, prot, tmode, moved] = await Promise.all([
        getSetting(BROWSER_COOKIE_MODE_KEY),
        getSetting(BROWSER_GPC_KEY),
        getSetting(BROWSER_PROTECTIONS_KEY),
        getSetting(BROWSER_TRANSLATION_MODE_KEY),
        getSetting(BROWSER_TRANSLATION_DEFAULT_KEY),
      ]);
      // The client reads a stored 'cloud' as 'hybrid'; the row is rewritten so the name does not linger.
      let translationMode: BrowserTranslationMode = parseBrowserTranslationMode(tmode) ?? 'hybrid';
      if (!moved) {
        // The mode row first: a crash between the two writes only repeats the move.
        translationMode = 'hybrid';
        await setSetting(BROWSER_TRANSLATION_MODE_KEY, 'hybrid');
        await setSetting(BROWSER_TRANSLATION_DEFAULT_KEY, '1');
      } else if (tmode === 'cloud') {
        await setSetting(BROWSER_TRANSLATION_MODE_KEY, 'hybrid');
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
