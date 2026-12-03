import { create } from 'zustand';
import logger from '@/lib/logger';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  BROWSER_COOKIE_MODE_KEY,
  parseCookieMode,
  type CookieMode,
} from '@/lib/browser/site-keep';

interface BrowserSettingsState {
  cookieMode: CookieMode;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setCookieMode: (mode: CookieMode) => void;
  /** Back to the default, unhydrated: the rows go with the database. */
  reset: () => void;
}

const report = (err: unknown) => logger.captureException(err, { tags: { store: 'browser-settings-store' } });

export const useBrowserSettingsStore = create<BrowserSettingsState>()((set) => ({
  cookieMode: 'reject',
  hydrated: false,

  reset: () => set({ cookieMode: 'reject', hydrated: false }),

  hydrate: async () => {
    try {
      set({ cookieMode: parseCookieMode(await getSetting(BROWSER_COOKIE_MODE_KEY)), hydrated: true });
    } catch (err) {
      report(err);
      set({ hydrated: true });
    }
  },

  setCookieMode: (mode) => {
    set({ cookieMode: mode });
    setSetting(BROWSER_COOKIE_MODE_KEY, mode).catch(report);
  },
}));
