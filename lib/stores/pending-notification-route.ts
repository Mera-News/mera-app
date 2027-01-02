// pending-notification-route — the hand-off between a notification tap and the
// startup/PIN gate. Not a Zustand store: a plain module plus one settings row.
//
// WHY IT EXISTS. A tap can arrive when navigating is wrong or useless:
//   - the PIN lock is up (navigating would put a screen over the lock, or be
//     bounced to /pin-lock and lost);
//   - the startup gate (app/logged-in/index.tsx) has not run yet, so identity,
//     onboarding and the startup tab are still undecided;
//   - a JS reload is about to happen. Every background -> active return reloads
//     (lib/app-restart.ts), so a warm tap's navigation is usually wiped a moment
//     later.
// So a tap never navigates on its own authority. It STASHES the route, and the
// route is consumed either immediately (gate passed, PIN unlocked) or by the
// startup gate after it lands on the startup tab. PIN unlock goes back through
// /logged-in, so the gate covers that case too.
//
// PERSISTED, not only in memory, because of the reload: the warm listener in
// the pre-reload JS context writes the row, and the startup gate in the new
// context reads it. Memory is the fast path; the row is the one that survives.
//
// NAVIGATED-NOW ROWS SURVIVE TOO. With the gate open (no PIN, startup gate
// passed) the listener navigates at once, in the very context the tap's own
// foreground reload is about to replace, and the tap is already marked handled
// so the new boot skips it. So the immediate path KEEPS the row, stamped
// `navigatedAt`: the same context never reopens it, a new context reopens it
// once if the navigation was under NAVIGATED_ROUTE_REOPEN_MS ago (the reload
// lands within a second or two of the tap), and after that it is dropped.
//
// IMPORT DISCIPLINE. The startup gate and the notification service both import
// this, so it must not drag the SQLite singleton into their suites:
// setting-service is lazy-required at the call site (same rule as
// lib/app-restart.ts).

import logger from '@/lib/logger';
import { normalizeLegacyHref } from '@/lib/algorithms/legacy-href';

/** Every destination a notification tap may open. Route paths never change
 *  here: the harness drives the app by deep link. */
export type NotificationHref =
  | '/logged-in/app_container/feed'
  | { pathname: '/logged-in/suggestion-detail'; params: { articleSuggestionId: string } }
  | { pathname: '/logged-in/article-detail'; params: { articleId: string } }
  | { pathname: '/logged-in/feedback-request'; params: { id: string } }
  // The trial's reminder: the RevenueCat paywall, through Manage plan.
  | { pathname: '/logged-in/preferences/manage-subscription'; params: { plans: '1' } };

/** A feedback request id is a Mongo ObjectId: 24 hex characters. */
export function isFeedbackRequestId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v);
}

interface PendingRoute {
  href: NotificationHref;
  userId: string;
  /** Epoch ms of the tap (stash time). */
  at: number;
  /** Epoch ms the immediate path navigated to it, or null while it waits for
   *  the startup gate. */
  navigatedAt: number | null;
}

export const PENDING_NOTIFICATION_ROUTE_KEY = 'pending_notification_route';

/** A stash older than this is dropped rather than opened. Long enough for a
 *  reload plus a PIN entry; short enough that an abandoned tap never opens a
 *  screen out of nowhere on some later launch. */
export const PENDING_ROUTE_MAX_AGE_MS = 10 * 60 * 1000;

/** How long after an immediate navigation a NEW JS context may reopen the
 *  route. Covers the foreground reload that follows a tap (a second or two);
 *  short so an unrelated later return never reopens an old screen. */
export const NAVIGATED_ROUTE_REOPEN_MS = 30 * 1000;

let memory: PendingRoute | null = null;
let startupGatePassed = false;
/** `navigatedAt` of the row THIS context navigated to. A module variable on
 *  purpose: it dies with the reload, which is exactly what lets the next
 *  context tell "wiped by a reload" from "already shown here". */
let navigatedHereAt: number | null = null;

function settings(): typeof import('@/lib/database/services/setting-service') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/database/services/setting-service');
}

/** The Dashboard route a stash written by a pre-navx bundle carries. Still
 *  accepted for one release (the bundle that wrote it may be replaced by an
 *  OTA reload between the tap and the consume) and read as the Feed route. */
const LEGACY_DASHBOARD_HREF = '/logged-in/app_container/for_you';

function isHref(v: unknown): v is NotificationHref {
  if (v === '/logged-in/app_container/feed') return true;
  if (!v || typeof v !== 'object') return false;
  const o = v as { pathname?: unknown; params?: Record<string, unknown> };
  if (o.pathname === '/logged-in/suggestion-detail') {
    return typeof o.params?.articleSuggestionId === 'string' && o.params.articleSuggestionId !== '';
  }
  if (o.pathname === '/logged-in/article-detail') {
    return typeof o.params?.articleId === 'string' && o.params.articleId !== '';
  }
  if (o.pathname === '/logged-in/feedback-request') {
    return isFeedbackRequestId(o.params?.id);
  }
  if (o.pathname === '/logged-in/preferences/manage-subscription') return o.params?.plans === '1';
  return false;
}

function parse(raw: string | null): PendingRoute | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (p && p.href === LEGACY_DASHBOARD_HREF) p.href = normalizeLegacyHref(p.href)?.pathname;
    if (p && typeof p.userId === 'string' && typeof p.at === 'number' && isHref(p.href)) {
      const navigatedAt = typeof p.navigatedAt === 'number' ? p.navigatedAt : null;
      return { href: p.href, userId: p.userId, at: p.at, navigatedAt };
    }
  } catch {
    // fall through: a corrupt row is the same as no row
  }
  return null;
}

/**
 * Record where a tap should go. Awaits the settings write so a caller about to
 * be reloaded has the row on disk first. Never throws: a failed write leaves
 * the memory copy, which is still enough when no reload happens.
 */
export async function stashPendingNotificationRoute(
  href: NotificationHref,
  userId: string,
  now: number = Date.now(),
): Promise<void> {
  memory = { href, userId, at: now, navigatedAt: null };
  navigatedHereAt = null;
  try {
    await settings().setSetting(PENDING_NOTIFICATION_ROUTE_KEY, JSON.stringify(memory));
  } catch (err) {
    logger.captureException(err, {
      tags: { module: 'pending-notification-route', method: 'stash' },
    });
  }
}

/** The pending route: memory first, then the row (after a reload). Never
 *  throws; an unreadable row is no row. */
async function readPending(): Promise<PendingRoute | null> {
  if (memory) return memory;
  try {
    return parse(await settings().getSetting(PENDING_NOTIFICATION_ROUTE_KEY));
  } catch (err) {
    logger.captureException(err, {
      tags: { module: 'pending-notification-route', method: 'read' },
    });
    return null;
  }
}

async function deleteRow(): Promise<void> {
  try {
    await settings().deleteSetting(PENDING_NOTIFICATION_ROUTE_KEY);
  } catch (err) {
    logger.captureException(err, {
      tags: { module: 'pending-notification-route', method: 'delete' },
    });
  }
}

/**
 * THE STARTUP GATE'S CALL. Take the pending route, if any, and clear it
 * (memory and row) so it opens exactly once. Returns null when there is none,
 * when it belongs to another user, when it is older than
 * {@link PENDING_ROUTE_MAX_AGE_MS}, or when it was already navigated to: in
 * this context always, in a new context once the reopen window has passed.
 * Never throws.
 */
export async function consumePendingNotificationRoute(
  userId: string | null | undefined,
  now: number = Date.now(),
): Promise<NotificationHref | null> {
  const pending = await readPending();
  memory = null;
  await deleteRow();
  if (!pending || !userId || pending.userId !== userId) return null;
  if (pending.navigatedAt !== null) {
    if (pending.navigatedAt === navigatedHereAt) return null; // shown in this context
    return now - pending.navigatedAt <= NAVIGATED_ROUTE_REOPEN_MS ? pending.href : null;
  }
  if (now - pending.at > PENDING_ROUTE_MAX_AGE_MS) return null;
  return pending.href;
}

/**
 * THE NOTIFICATION SERVICE'S CALL, when the gate is open and it is about to
 * navigate. Returns the route (null under the same rules as
 * {@link consumePendingNotificationRoute}) and, instead of deleting the row,
 * re-stamps it `navigatedAt` (awaited) so a reload that wipes this navigation
 * still reaches the route. Never throws.
 */
export async function takePendingNotificationRouteForNavigation(
  userId: string | null | undefined,
  now: number = Date.now(),
): Promise<NotificationHref | null> {
  const pending = await readPending();
  memory = null;
  if (
    !pending ||
    !userId ||
    pending.userId !== userId ||
    pending.navigatedAt !== null ||
    now - pending.at > PENDING_ROUTE_MAX_AGE_MS
  ) {
    await deleteRow();
    return null;
  }
  const navigated: PendingRoute = { ...pending, navigatedAt: now };
  navigatedHereAt = now;
  try {
    await settings().setSetting(PENDING_NOTIFICATION_ROUTE_KEY, JSON.stringify(navigated));
  } catch (err) {
    logger.captureException(err, {
      tags: { module: 'pending-notification-route', method: 'take' },
    });
  }
  return pending.href;
}

/**
 * Is a feedback-request route stashed that something is still going to open?
 * Read WITHOUT consuming, by the feedback-request auto-show host, so it never
 * pushes the modal while the startup gate or the tap handler is about to push
 * it too. True under exactly the rules the two takers would open it by: not
 * yet navigated and younger than {@link PENDING_ROUTE_MAX_AGE_MS}, or
 * navigated in an EARLIER context within {@link NAVIGATED_ROUTE_REOPEN_MS}.
 * Never throws.
 */
export async function isFeedbackRequestRoutePending(now: number = Date.now()): Promise<boolean> {
  const pending = await readPending();
  if (!pending) return false;
  const href = pending.href;
  if (typeof href !== 'object' || href.pathname !== '/logged-in/feedback-request') return false;
  if (pending.navigatedAt === null) return now - pending.at <= PENDING_ROUTE_MAX_AGE_MS;
  if (pending.navigatedAt === navigatedHereAt) return false;
  return now - pending.navigatedAt <= NAVIGATED_ROUTE_REOPEN_MS;
}

/**
 * Called by the startup gate (app/logged-in/index.tsx) once it has sent the
 * user to their startup tab, and when setup ends. From then on a tap in this
 * JS context may navigate immediately (PIN permitting). Memory only, on
 * purpose: a reload must go through the gate again.
 */
export function markStartupGatePassed(): void {
  startupGatePassed = true;
}

/**
 * Called when the root tree unmounts. Android can destroy the Activity and keep
 * this JS context; the next tree's router is unbound until its first render, so
 * a tap until its own gate passes must stash, not navigate (MERA-APP-9P).
 */
export function closeStartupGate(): void {
  startupGatePassed = false;
}

export function isStartupGatePassed(): boolean {
  return startupGatePassed;
}

/** Test seam: forget memory state, as a JS reload would. */
export function __resetPendingNotificationRouteForTests(): void {
  memory = null;
  startupGatePassed = false;
  navigatedHereAt = null;
}
