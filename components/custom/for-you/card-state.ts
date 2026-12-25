// Which sentence leads the Feed's counts card when it is not the day's counts
// (owner): ONE lead row (Mera mark, sentence, ⌄) for every state, so the card
// has one layout. RN-free, so it is tested alone.
//
//  - 'outage'   a model lane is down (route1): ranks above everything
//  - 'limited'  the read hold: when Mera reads again
//  - 'error'    scoring failed: what went wrong (the old red status icon)
//  - 'syncFailed'  a foreground refresh failed or paused offline: the line
//               names the step that worked and the one that did not
//  - 'fetched'  nothing published in the last 24 hours
//  - 'analysed' published, none analysed, and nothing waiting to be (idle):
//               in `deferred` articles ARE waiting, so "couldn't" is untrue
//  - 'relevant' analysed, none relevant
//  - 'offline'  any zero while the device is offline: the reason is the
//               connection, so the card leads with the offline line instead
//
// The limit, then the error, then a failed refresh win over everything. The zeros never show while a
// run is in flight (the statsSync* sentence speaks) or with no facts (the
// no-facts card owns the Feed).

import type { Lane } from '@/lib/llm/router/lanes';
import type { FeedStatusMode } from '@/lib/feed-status-mode';
import type { FeedSyncState, SyncErrorCode } from '@/lib/scheduler/feed-sync/feed-sync-types';

export type SyncFailure =
  | { readonly kind: 'failed'; readonly failedAtState?: FeedSyncState; readonly errorCode?: SyncErrorCode }
  | { readonly kind: 'paused-offline' };

/** The sync message's failure, or null for any other state. */
export function syncFailureOf(
  m: { readonly state: string; readonly failedAtState?: FeedSyncState; readonly errorCode?: SyncErrorCode } | null,
): SyncFailure | null {
  if (m?.state === 'failed') return { kind: 'failed', failedAtState: m.failedAtState, errorCode: m.errorCode };
  return m?.state === 'paused-offline' ? { kind: 'paused-offline' } : null;
}

const FAILED_AT_KEY: Partial<Record<FeedSyncState, string>> = {
  'fetching-topic-ids': 'feed.syncFailed.fetch',
  diffing: 'feed.syncFailed.check',
  hydrating: 'feed.syncFailed.download',
  persisting: 'feed.syncFailed.download',
  scoring: 'feed.syncFailed.score',
};

/** The i18n key of a failure's line; null when another surface owns it (no topics). */
export function syncFailureKey(f: SyncFailure | null): string | null {
  if (!f) return null;
  if (f.kind === 'paused-offline' || f.errorCode === 'offline') return 'common.offlineBannerOffline';
  if (f.errorCode === 'auth-expired') return 'feed.syncFailed.session';
  if (f.errorCode === 'no-topics-configured') return null;
  const at = f.failedAtState;
  if (f.errorCode === 'storage-error' && (at === 'hydrating' || at === 'scoring')) return 'feed.syncFailed.storage';
  return (at && FAILED_AT_KEY[at]) || 'feed.syncFailed.start';
}

/** The limited sentence's key: names the unread articles below only when a
 *  number of them is known and above zero. */
export function readHoldSentenceKey(day: 'today' | 'tomorrow', waiting: number | null) {
  const w = waiting != null && waiting > 0;
  return day === 'today'
    ? w ? ('feed.readHold.waitingToday' as const) : ('feed.readHold.bodyToday' as const)
    : w ? ('feed.readHold.waitingTomorrow' as const) : ('feed.readHold.bodyTomorrow' as const);
}

/** The held card's gap (owner: the upgrade moment names what is waiting):
 *  what Mera read and what still waits, only when both a found count and a
 *  waiting count are known and above zero; else null and the plain sentence. */
export function readHoldGap(found: number, read: number, waiting: number | null): { read: number; waiting: number } | null {
  return found > 0 && waiting != null && waiting > 0 ? { read: Math.max(0, read), waiting } : null;
}

/** The lanes whose outage the card names (fact-check and background fail quietly). */
export type OutageLane = Extract<Lane, 'scoring' | 'chat-tools' | 'chat-single' | 'topics'>;
const OUTAGE_LANES: readonly OutageLane[] = ['scoring', 'chat-tools', 'chat-single', 'topics'];

/** The down lanes the reader's setup actually uses: the cloud runs all four;
 *  On this phone shows none, except chat when chat runs in the cloud. */
export function outageLanesOf(
  down: Partial<Record<Lane, unknown>>,
  mode: { readonly onDevice: boolean; readonly chatInCloud: boolean },
): OutageLane[] {
  const used = OUTAGE_LANES.filter((l) => (mode.onDevice ? mode.chatInCloud && l.startsWith('chat') : true));
  return used.filter((l) => down[l]);
}

export type OutageLine = 'laneScoring' | 'laneChat' | 'laneTopics';
/** The "Paused" lines' keys (feed.outage.<key>), once each, in a fixed order. */
export function outageLineKeys(lanes: readonly OutageLane[]): OutageLine[] {
  const out: OutageLine[] = [];
  if (lanes.includes('scoring')) out.push('laneScoring');
  if (lanes.some((l) => l.startsWith('chat'))) out.push('laneChat');
  if (lanes.includes('topics')) out.push('laneTopics');
  return out;
}

export type CardState = 'outage' | 'limited' | 'error' | 'syncFailed' | 'fetched' | 'analysed' | 'relevant' | 'offline';

export interface CardStateInput {
  readonly mode: FeedStatusMode;
  readonly noFacts: boolean;
  readonly offline: boolean;
  readonly articleCount: number;
  readonly analysedCount: number;
  readonly relevantCount: number;
  readonly syncFailure: SyncFailure | null;
  /** A refresh has ended in this launch, whatever its result: only then can an empty Feed be the news's fault. */
  readonly attempted: boolean;
  /** Down lanes that apply to this reader (`outageLanesOf`); absent means none. */
  readonly outageLanes?: readonly OutageLane[];
}

export function cardState(i: CardStateInput): CardState | null {
  if (i.outageLanes?.length) return 'outage';
  if (i.mode === 'limited') return 'limited';
  if (i.mode === 'error') return 'error';
  if (syncFailureKey(i.syncFailure)) return 'syncFailed';
  if (i.noFacts || (i.mode !== 'idle' && i.mode !== 'deferred')) return null;
  const zero: CardState | null =
    i.articleCount === 0
      ? // Stored stories with no published count: the count is read after them on a launch.
        i.relevantCount > 0
        ? null
        : 'fetched'
      : i.analysedCount === 0
        ? i.mode === 'idle'
          ? 'analysed'
          : null
        : i.relevantCount === 0
          ? 'relevant'
          : null;
  if (zero && i.offline) return 'offline';
  return zero === 'fetched' && !i.attempted ? null : zero;
}

/** Whether the Feed has an issue to lead with: the limit, a scoring error, or a failed refresh that has a line. */
export function hasIssue(mode: FeedStatusMode, failure: SyncFailure | null, outage = false): boolean {
  return outage || mode === 'limited' || mode === 'error' || syncFailureKey(failure) !== null;
}

/** The bar line's tone (owner): `alert` (ink2 text, no icon) when Mera is
 *  stuck (nothing fetched, the daily limit, nothing analysed, a scoring
 *  error, a failed refresh, an outage); ink in every other state. */
export type MarkTone = 'alert' | 'normal';
export function markTone(state: CardState | null): MarkTone {
  return state === 'outage' || state === 'fetched' || state === 'limited' || state === 'analysed' || state === 'error' || state === 'syncFailed' ? 'alert' : 'normal';
}

/** The bar's ONE short line for a state (owner: the bar stays one line; the
 *  state's full sentence, support included, is in the panel). `stories` is the
 *  story-count line ("No stories for you yet" at zero); null is no state. */
export function barLineKey(state: CardState | null, failure: SyncFailure | null): string | null {
  switch (state) {
    case 'outage':
      return 'feed.outage.title';
    case 'limited':
      return 'feedStatus.modeLimited';
    case 'error':
      return 'feedStatus.modeError';
    case 'offline':
      return 'errors.scoring.offline.title';
    case 'fetched':
      return 'feed.bar.cantReach';
    case 'analysed':
    case 'relevant':
      return 'stories';
    case 'syncFailed': {
      const key = syncFailureKey(failure);
      if (key === 'common.offlineBannerOffline') return 'errors.scoring.offline.title';
      if (key === 'feed.syncFailed.session' || key === 'feed.syncFailed.storage' || key === 'feed.syncFailed.score') return 'feedStatus.modeError';
      return 'feed.bar.cantReach';
    }
    default:
      return null;
  }
}

/** Joins the stats card's sentence parts (each a translated clause or
 *  sentence). Japanese and Chinese write no space after their full stop or
 *  comma, so "。 " would show; every other language takes one space. `lang`
 *  is the UI language (i18next: ja, zh-CN, zh-TW; any zh-* counts). */
export function joinClauses(parts: readonly string[], lang: string | undefined): string {
  const tight = /^(ja|zh)(-|$)/i.test(lang ?? '');
  return parts.join(tight ? '' : ' ');
}
