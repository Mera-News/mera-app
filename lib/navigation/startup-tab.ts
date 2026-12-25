// The device-local "which tab opens on launch" preference.
//
// Same shape as lib/subscription/first-open-dismissal.ts, and for the same
// reason: `hydrateAllStores()` (lib/database/hydrate-stores.ts) is
// fire-and-forget, so the cold-start router in app/logged-in/index.tsx can
// reach its `router.replace` before the Zustand store has hydrated from disk,
// silently ignoring the preference. This leaf module reads the setting directly
// (`getSetting`, no Zustand) so that router never depends on hydration timing.
// `lib/stores/startup-tab-store.ts` still hydrates in the normal Promise.all;
// it drives the settings UI, nothing else.
//
// Values are the tab route names: `feed | stories | world | library | you`
// (an older build reading `stories` or `you` falls back to its default). Older builds
// stored `for_you` (the Dashboard) and `around` (Explore). Those are
// translated ON READ (`for_you` -> feed, `around` -> world) and the row is
// never rewritten, so an old backup restored onto this build still parses, a
// new value restored onto an older build falls back to its default, and there
// is no migration to run twice.

import { hasAnyFacts } from '@/lib/database/services/fact-service';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { getSetting } from '@/lib/database/services/setting-service';
import { countActiveTopicsIncludingStaged } from '@/lib/database/services/topic-service';
import { getMeraAi, hydrateMeraAi } from '@/lib/subscription/use-mera-ai';

export const STARTUP_TAB_SETTING_KEY = 'startup_tab';

/** A tab that can open on launch; each is a route folder under app_container. */
export type StartupTab = 'feed' | 'stories' | 'world' | 'library' | 'you';
/** The same type under the name DisplaySettingsScreen imports. */
export type LaunchTab = StartupTab;

export const STARTUP_TAB_DEFAULT = 'feed' as const;

const VALID_STARTUP_TABS: readonly string[] = ['feed', 'stories', 'world', 'library', 'you'];
const LEGACY_STARTUP_TABS: Readonly<Record<string, StartupTab>> = {
  for_you: 'feed',
  around: 'world',
};

/** Narrows a raw settings-table string to a current tab, translating the two
 *  old route names and falling back to the default on anything else (unset,
 *  corrupt, or a value from a newer build). Never returns an old route name. */
export function parseStartupTab(raw: string | null | undefined): StartupTab {
  const v = raw ?? '';
  if (VALID_STARTUP_TABS.includes(v)) return v as StartupTab;
  return LEGACY_STARTUP_TABS[v] ?? STARTUP_TAB_DEFAULT;
}

/**
 * Which tab route should open on launch: a stored pick, else Explore on Free,
 * else World for a reader with no facts, no topics and no places (their Feed
 * has nothing to fetch; a place alone syncs, D1), else the default (the Feed,
 * D3). Read at cold launch only, straight from the DB, so no tab flashes.
 * FAILS to the default ('feed') on an unreadable setting: there is no wrong side
 * to fail toward here, so it collapses to "behave as if the user never set a
 * preference."
 */
export async function readStartupTab(): Promise<StartupTab> {
  try {
    // Before every return, so For you mounts already knowing whether it is locked. A failed
    // read leaves access unknown and must not cost the reader their pick.
    await hydrateMeraAi().catch(() => undefined);
    const stored = await getSetting(STARTUP_TAB_SETTING_KEY);
    if (stored) return parseStartupTab(stored);
    if (getMeraAi() === 'off') return 'world';
    if (
      !(await hasAnyFacts()) &&
      (await countActiveTopicsIncludingStaged()) === 0 &&
      (await getAllLocations()).length === 0
    ) {
      return 'world';
    }
    return STARTUP_TAB_DEFAULT;
  } catch {
    return STARTUP_TAB_DEFAULT;
  }
}
