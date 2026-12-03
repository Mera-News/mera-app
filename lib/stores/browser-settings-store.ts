import { create } from 'zustand';
import logger from '@/lib/logger';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  BROWSER_COOKIE_MODE_KEY,
  BROWSER_COOKIE_SITE_MODES_KEY,
  parseCookieMode,
  parseCookieSiteModes,
  serializeCookieSiteModes,
  type CookieMode,
} from '@/lib/browser/site-keep';

interface BrowserSettingsState {
  cookieMode: CookieMode;
  /** Per-site override of the default; a site absent here follows `cookieMode`. */
  siteModes: Record<string, CookieMode>;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCookieMode: (mode: CookieMode) => void;
  setSiteMode: (siteKey: string, mode: CookieMode | null) => void;
  /** Back to the default, unhydrated: the rows go with the database. */
  reset: () => void;
}

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set, get) => ({
  cookieMode: 'reject',
  siteModes: {},
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', siteModes: {}, hydrated: false }),

  hydrate: async () => {
    try {
      const [mode, sites] = await Promise.all([
        getSetting(BROWSER_COOKIE_MODE_KEY),
        getSetting(BROWSER_COOKIE_SITE_MODES_KEY),
      ]);
      set({ cookieMode: parseCookieMode(mode), siteModes: parseCookieSiteModes(sites), hydrated: true });
    } catch (err) {
      report(err);
      set({ hydrated: true });
    }
  },

  setCookieMode: (mode) => {
    set({ cookieMode: mode });
    setSetting(BROWSER_COOKIE_MODE_KEY, mode).catch(report);
  },

  setSiteMode: (siteKey, mode) => {
    const next = { ...get().siteModes };
    if (mode === null) delete next[siteKey];
    else next[siteKey] = mode;
    set({ siteModes: next });
    setSetting(BROWSER_COOKIE_SITE_MODES_KEY, serializeCookieSiteModes(next)).catch(report);
  },
}));
