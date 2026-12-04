import { create } from 'zustand';
import logger from '@/lib/logger';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  BROWSER_COOKIE_MODE_KEY,
  BROWSER_GPC_KEY,
  BROWSER_PROTECTIONS_KEY,
  PROTECTION_NAMES,
  parseCookieMode,
  parseGpc,
  parseProtections,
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
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCookieMode: (mode: CookieMode) => void;
  setGpc: (on: boolean) => void;
  setProtection: (name: ProtectionName, on: boolean) => void;
  /** Back to the default, unhydrated: the rows go with the database. */
  reset: () => void;
}

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set, get) => ({
  cookieMode: 'reject',
  gpc: false,
  protections: parseProtections(null),
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', gpc: false, protections: parseProtections(null), hydrated: false }),

  hydrate: async () => {
    try {
      const [mode, gpc, prot] = await Promise.all([getSetting(BROWSER_COOKIE_MODE_KEY), getSetting(BROWSER_GPC_KEY), getSetting(BROWSER_PROTECTIONS_KEY)]);
      set({ cookieMode: parseCookieMode(mode), gpc: parseGpc(gpc), protections: parseProtections(prot), hydrated: true });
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

  // Stored as the names turned off, so a missing row is every protection on.
  setProtection: (name, on) => {
    const protections = { ...get().protections, [name]: on };
    set({ protections });
    const off = Object.fromEntries(PROTECTION_NAMES.filter((n) => !protections[n]).map((n) => [n, false]));
    setSetting(BROWSER_PROTECTIONS_KEY, JSON.stringify(off)).catch(report);
  },
}));
