// The one Mera button's rules, as pure functions: where it shows, which page
// it speaks for while a switch is in flight, and which chat a tap opens.
//
// RN-free, so the rules are unit-tested on their own (MeraButtonHost wires
// them to expo-router's segments and the stores).

import { articleChatContext, type AskMeraSubject } from '@/components/custom/floating-chat/ask-mera';
import type { ChatContext } from '@/lib/stores/floating-chat-store';
import { MERA_BUTTON_BAR_GAP, MERA_BUTTON_EDGE, MERA_BUTTON_SIZE, TAB_BAR_HEIGHT } from '@/lib/navigation/tab-bar';

import type { CornerFrame } from './corner';

/** Below the header's bottom edge. */
const TOP_GAP = 12;
/** The tab header below the safe area (5 + 42 + 5), until a tab reports. */
const HEADER_FALLBACK = 52;

/**
 * The full-screen wrapper the button is placed in. It must stay invisible to
 * accessibility: no testID, no accessible, modal or hiding flags, so Fabric
 * flattens it and no native full-screen view sits over the app. A
 * materialized one (it carried a testID) left the accessibility snapshot
 * with nothing but "Ask Mera". Only the button itself is an element.
 */
export const OVERLAY_PROPS = { pointerEvents: 'box-none' } as const;

export interface ButtonGeometry {
  /** The largest reported tab-header bottom (window points), or null. */
  readonly tabHeaderBottom: number | null;
  /** The folded tab-bar top, from the window bottom, or null. */
  readonly tabBarTop: number | null;
  readonly insetsTop: number;
  readonly insetsBottom: number;
}

/**
 * The ONE box the button rests and drags in, the same on every route (owner):
 * below the tabs' header, above the tab bar, even on Search and an article,
 * which have neither. The route is deliberately not an input, so the button
 * never moves when a screen opens.
 */
export function meraButtonFrame(size: { width: number; height: number }, g: ButtonGeometry): CornerFrame {
  return {
    width: size.width,
    height: size.height,
    top: (g.tabHeaderBottom ?? g.insetsTop + HEADER_FALLBACK) + TOP_GAP,
    bottom: (g.tabBarTop ?? g.insetsBottom + TAB_BAR_HEIGHT) + MERA_BUTTON_BAR_GAP,
    inset: MERA_BUTTON_EDGE,
    size: MERA_BUTTON_SIZE,
  };
}

/** What kind of route is showing, from expo-router's segments. */
export type MeraRouteKind = 'tab' | 'article' | 'search' | 'story' | 'other';

const ARTICLE_ROUTES: ReadonlySet<string> = new Set(['article-detail', 'suggestion-detail']);

/**
 * The route allowlist: every screen under `app_container` (the five tabs and
 * what their stacks push), Search, the two article pages and a followed
 * story's timeline. Everything else (the publication page, onboarding, the
 * feedback-request modal, sign-in and gate screens) is `other`, where the
 * button never shows.
 */
export function routeKindFor(segments: readonly string[]): MeraRouteKind {
  if (segments[0] !== 'logged-in') return 'other';
  const head = segments[1];
  if (head === 'app_container') return 'tab';
  if (head === 'search') return 'search';
  if (head === 'story-timeline') return 'story';
  if (head && ARTICLE_ROUTES.has(head)) return 'article';
  return 'other';
}

export interface VisibilityInput {
  readonly route: MeraRouteKind;
  /** The stored corner has loaded (no flash at a default corner on launch). */
  readonly hydrated: boolean;
  readonly chatOpen: boolean;
  readonly arrangeOpen: boolean;
  readonly keyboardUp: boolean;
  /** The reader is scrolling down (mera-button-away.ts) and no screen reader is on. */
  readonly scrolledAway: boolean;
  /** Free has no chat, so no button: it shows only for 'on'. 'unknown' hides too, so a Free launch never flashes it in then out. */
  readonly meraAi: 'unknown' | 'on' | 'off';
}

/**
 * Whether the button shows. Never gated on focus or on the surface: those
 * lag a tab switch by a few frames, which is what made per-tab buttons blink.
 * On a tab the keyboard and World's Arrange hide it, and on Search the keyboard
 * does; on an article and a story timeline it rides above the keyboard instead.
 */
export function meraButtonVisible({ route, hydrated, chatOpen, arrangeOpen, keyboardUp, scrolledAway, meraAi }: VisibilityInput): boolean {
  if (route === 'other' || !hydrated || chatOpen || scrolledAway || meraAi !== 'on') return false;
  if (route === 'tab' && arrangeOpen) return false;
  if ((route === 'tab' || route === 'search') && keyboardUp) return false;
  return true;
}

/** A value that may briefly go null during a switch: keep the last real one. */
export function lastKnown<T>(previous: T | null, next: T | null): T | null {
  return next ?? previous;
}

/**
 * The chat a tap opens when the page alone does not decide it: an article
 * page opens Mera on that article. Undefined means "the page's own context"
 * (MeraButton derives it from the page key, the One interest fact included).
 */
export function buttonContextFor(route: MeraRouteKind, article: AskMeraSubject | null): ChatContext | undefined {
  if (route !== 'article' || !article) return undefined;
  return articleChatContext(article) ?? undefined;
}
