import { create } from 'zustand';
import logger from '@/lib/logger';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  BROWSER_COOKIE_MODE_KEY,
  BROWSER_GPC_KEY,
  parseCookieMode,
  parseGpc,
  type CookieMode,
} from '@/lib/browser/site-keep';

interface BrowserSettingsState {
  cookieMode: CookieMode;
  /** Global Privacy Control: ask sites not to sell or share data. Off by default. */
  gpc: boolean;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCookieMode: (mode: CookieMode) => void;
  setGpc: (on: boolean) => void;
  /** Back to the default, unhydrated: the rows go with the database. */
  reset: () => void;
}

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set) => ({
  cookieMode: 'reject',
  gpc: false,
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', gpc: false, hydrated: false }),

  hydrate: async () => {
    try {
      const [mode, gpc] = await Promise.all([getSetting(BROWSER_COOKIE_MODE_KEY), getSetting(BROWSER_GPC_KEY)]);
      set({ cookieMode: parseCookieMode(mode), gpc: parseGpc(gpc), hydrated: true });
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
}));
