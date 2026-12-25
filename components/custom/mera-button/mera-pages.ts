// What the Mera button opens on each page: the chat context, its intro and
// its starter chips.
//
// Pure: page id in, i18n keys and a ChatContext out. The starter pools live
// here and not in nav/page-registry so the one lane that writes chat copy owns
// them.
//
// A HINT MUST BE SOMETHING THE CURRENT ENGINE CAN DO (owner ruling, navx). The
// persona agent saves, changes and removes facts and answers questions; the
// follow-story agent can only `proposeTrack`. Hints that need a proposal tool
// (countries, source mutes, topic weights) come back with
// plans/ready_to_implement/mera-settings-proposals.
//
// `web` needs "Web search in chat" AND the cloud engine: on device there is no
// lookup of any kind. `cloud` marks a hint only the cloud engine can do, and is
// skipped on device. The page openers follow the same rule (introKeyFor).

import type { SurfaceId } from '@/components/custom/nav/page-registry';
import type { ChatContext, MeraPageKey } from '@/lib/stores/floating-chat-store';

interface HintDef {
  readonly key: string;
  readonly web?: true;
  readonly cloud?: true;
  /** What the tap puts in the composer, when it is not the hint's own text. */
  readonly draft?: string;
}

const ASK_NEWS: HintDef = { key: 'meraHints.askNews', web: true };

// No `profile` entry: Profile opens with the original welcome and its own chips
// (floating-chat/profile-welcome.ts).
const POOLS: Partial<Record<MeraPageKey, readonly HintDef[]>> = {
  feed: [
    { key: 'meraHints.feed.moreNews' },
    { key: 'meraHints.feed.addHome' },
    // Any cloud chat follows a story (onemera S3); on device only Stories can.
    // It took ASK_NEWS's place (Library keeps that one) so the pool stays at 3.
    { key: 'meraHints.stories.follow', cloud: true, draft: 'meraDraft.followStory' },
  ],
  interest: [{ key: 'meraHints.interest.change' }, { key: 'meraHints.interest.remove' }],
  stories: [{ key: 'meraHints.stories.follow' }, { key: 'meraHints.stories.name' }],
  world: [
    { key: 'meraHints.world.family' },
    { key: 'meraHints.world.behind', web: true },
  ],
  checks: [
    { key: 'meraHints.checks.claim', web: true },
    { key: 'meraHints.checks.quote', web: true },
  ],
  library: [ASK_NEWS, { key: 'meraHints.library.likeToRead' }],
  facts: [{ key: 'meraHints.facts.change' }, { key: 'meraHints.facts.remove' }],
  sources: [{ key: 'meraHints.sources.whoBehind', web: true }, { key: 'meraHints.sources.whatFollow' }],
  // The generic set (owner M5). The second reuses an existing chip string.
  settings: [{ key: 'meraHints.settings.whatCanYouDo' }, { key: 'floatingChat.chipDataHandlingMessage' }],
};

const DIRECT: Readonly<Record<string, MeraPageKey>> = {
  feed: 'feed',
  stories: 'stories',
  world: 'world',
  checks: 'checks',
  saved: 'library',
  history: 'library',
  profile: 'profile',
  facts: 'facts',
  sources: 'sources',
  // The other View-all screens on You carry no pool of their own: the Profile
  // hints fit them (they all edit what Mera knows).
  hygiene: 'profile',
  activity: 'profile',
  config: 'profile',
};

/** Pages whose chat edits facts, marked `origin: 'profile'`. The combination
 *  topic pass no longer reads it: every persona chat's close may owe one. */
const FACT_EDITING: ReadonlySet<MeraPageKey> = new Set([
  'profile',
  'facts',
  'sources',
  'interest',
]);

/**
 * The page key for a surface id. The button is ALWAYS shown (owner): every
 * surface this table does not name (Settings and its sub-screens, Search, the
 * inbox, a page added later) gets the generic set, which opens a plain persona
 * chat. Null only while no surface is reported yet.
 */
export function pageKeyFor(surface: SurfaceId | null | undefined): MeraPageKey | null {
  if (!surface) return null;
  if (surface.startsWith('country:') || surface.startsWith('place:') || surface.startsWith('pub:')) return 'world';
  if (surface.startsWith('interest:')) return 'interest';
  return DIRECT[surface] ?? 'settings';
}

/** The fact id of a One interest surface (`interest:<factId>`), else null. */
export function interestFactId(surface: string | null | undefined): string | null {
  if (!surface?.startsWith('interest:')) return null;
  const id = surface.slice('interest:'.length);
  return id.length > 0 ? id : null;
}

function hintDefs(page: MeraPageKey, webSearch: boolean, onDevice: boolean): readonly HintDef[] {
  return (POOLS[page] ?? []).filter((h) => !(h.cloud && onDevice) && (!h.web || (webSearch && !onDevice)));
}

/** The page's starter keys, minus what this engine cannot do. */
export function hintKeys(page: MeraPageKey, webSearch: boolean, onDevice = false): string[] {
  return hintDefs(page, webSearch, onDevice).map((h) => h.key);
}

/** The chat the button opens. `subject` is the fact statement on One interest. */
export function chatContextFor(page: MeraPageKey, subject?: string): ChatContext {
  if (page === 'stories') return { kind: 'follow-story', page: 'stories' };
  return {
    kind: 'persona',
    page,
    ...(FACT_EDITING.has(page) ? { origin: 'profile' as const } : {}),
    ...(page === 'interest' && subject ? { subject } : {}),
  };
}

/**
 * The intro line the chat opens with (client-side, zero model calls).
 * `webAvailable` is the web-search setting AND the cloud engine. On device the
 * pages that would promise a lookup open with a line that promises none.
 */
export function introKeyFor(page: MeraPageKey, webAvailable: boolean, onDevice = false): string {
  if (page === 'stories') return 'trackedStories.followChatIntro';
  if (onDevice) {
    if (page === 'checks') return 'chat.cloudOnlyNotice';
    if (page === 'feed' || page === 'library' || page === 'world' || page === 'sources') {
      return `meraIntro.onDevice.${page}`;
    }
  }
  if (page === 'checks' && !webAvailable) return 'meraIntro.checksNoWeb';
  return `meraIntro.${page}`;
}

export interface PageStarter {
  /** i18n key of the chip label (the hint itself). */
  readonly labelKey: string;
  /** What lands in the composer: an i18n key plus its options. */
  readonly draftKey: string;
  readonly draftOptions?: Readonly<Record<string, string>>;
}

/**
 * The page's starters: every hint in the pool as a chip whose tap fills the
 * composer, never sends (owner ruling). On One interest the two drafts carry
 * the fact itself, because the page never reaches the model.
 */
export function pageStarters(
  page: MeraPageKey,
  webSearch: boolean,
  subject?: string,
  onDevice = false,
): PageStarter[] {
  return hintDefs(page, webSearch, onDevice).map(({ key: labelKey, draft }) => {
    if (page === 'interest' && subject) {
      const draftKey =
        labelKey === 'meraHints.interest.remove'
          ? 'meraDraft.removeInterest'
          : 'meraDraft.changeInterest';
      return { labelKey, draftKey, draftOptions: { statement: subject } };
    }
    return { labelKey, draftKey: draft ?? labelKey };
  });
}

/** Every i18n key this module can return, for the en.json presence test. */
export function allKeys(): string[] {
  const keys = new Set<string>();
  for (const pool of Object.values(POOLS)) {
    for (const h of pool ?? []) {
      keys.add(h.key);
      if (h.draft) keys.add(h.draft);
    }
  }
  for (const page of Object.keys(POOLS) as MeraPageKey[]) {
    keys.add(introKeyFor(page, true));
    keys.add(introKeyFor(page, false));
    keys.add(introKeyFor(page, true, true));
  }
  keys.add('meraDraft.changeInterest');
  keys.add('meraDraft.removeInterest');
  return [...keys];
}
