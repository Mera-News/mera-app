import i18next from 'i18next';
import { AccessibilityInfo } from 'react-native';
import type React from 'react';
import logger from '@/lib/logger';
import { TOAST_MIN_DURATION_MS, rearm, close as closeToast, useToastQueue } from './toast/toast-queue';
import type { ToastTone } from '@/components/custom/toast/MeraToast';

// The readable floor for any toast's lifetime lives with the queue.
// Re-exported so this module stays its public home.
export { TOAST_MIN_DURATION_MS };

/** Options for a notification-center-backed toast (see showNotifiedToast). */
export interface NotifiedToastOptions {
    type: string;
    source: string;
    title: string;
    body: string;
    /** Stored on the row only (MaterialIcons name); the toast's glyph comes from `type`. */
    icon?: string;
    context?: Record<string, unknown>;
    actions?: { id: string; labelKey?: string; label?: string }[];
    /**
     * Opt-in — plumbed straight through to `notify()`'s `dedupeDaily`.
     * Suppresses the persisted notification-center row (not this transient
     * toast) when one with the same `(type, source)` was already created
     * today (UTC). Leave unset for callers where a same-day repeat is a
     * genuinely distinct event (default `false`, unchanged behaviour).
     */
    dedupeDaily?: boolean;
    /** Plumbed straight through to `notify()`: row types this row replaces. */
    replaces?: string[];
    /** false: the toast has no fade of its own after its hold; the deck's default exit closes it. */
    fly?: boolean;
}

/**
 * Global Toast Manager Service
 *
 * Provides a way to show toast notifications from non-React contexts
 * (like Apollo Client error links, utility functions, etc.)
 *
 * Usage:
 * 1. Initialize with toast instance from a React component using useToast()
 * 2. Call toastManager.showNetworkError() or toastManager.showError() from anywhere
 */

/**
 * The subset of useToast()'s show() options this manager actually passes.
 * No `placement`: the top deck is the app's ONLY toast mechanism, so every
 * method here joins the one stack behind whatever card is already showing.
 */
export interface ToastShowOptions {
    /** Shown again with the same id, a card takes the old one's place. */
    id?: string;
    /** null = persistent lane: stays until dismissed (toast-queue). */
    duration?: number | null;
    onClosed?: () => void;
    render: (props: { id: string }) => React.ReactNode;
}

type ToastFunction = {
    show: (options: ToastShowOptions) => string;
    close: (id: string) => void;
    closeAll: () => void;
    isActive: (id: string) => boolean;
};

/** How long the Undo toast shows "Change undone" before it leaves (design: 1.4 s). */
export const UNDONE_HOLD_MS = 1400;
/** How long the Undo toast waits for an undo in flight before its own timer may end it. */
const UNDO_PENDING_MS = 10000;
/** Row actions that take back what the notice says. */
const UNDOING_ACTIONS: ReadonlySet<string> = new Set(['add-fact-back', 'restore-ended-facts']);

// Toasts that stay when the app language changes (the switch's own messages, a card written
// in a language on purpose). Everything else is closed: its text was resolved in the old one.
const pinnedToastIds = new Set<string>();
/** Opt a toast out of the close on a language switch. Returns the id for chaining. */
export function keepToastAcrossLanguageSwitch(id: string): string {
    pinnedToastIds.add(id);
    return id;
}

let watchingLanguage = false;
function closeToastsOnLanguageSwitch(): void {
    if (watchingLanguage) return;
    watchingLanguage = true;
    // Required at call time: the client store reaches the database (card graph stays jest-safe).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useAppLanguageStore } = require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store');
    useAppLanguageStore.subscribe((state, prev) => {
        if (state.appLanguage === prev.appLanguage) return;
        for (const { id } of useToastQueue.getState().entries) {
            if (!pinnedToastIds.has(id)) closeToast(id);
        }
    });
}

class ToastManager {
    private toastInstance: ToastFunction | null = null;
    private lastErrorTime = 0;
    private readonly DEBOUNCE_DURATION = 5000; // 5 seconds
    // Cached screen-reader flag, read imperatively (this is a non-React singleton, no hooks),
    // refreshed lazily on each notified toast: a notice then never leaves on a timer.
    private screenReader = false;

    constructor() {
        this.refreshReduceMotion();
    }

    private refreshReduceMotion(): void {
        AccessibilityInfo.isScreenReaderEnabled()
            .then((enabled) => {
                this.screenReader = enabled;
            })
            .catch(() => {
                /* default: no screen reader */
            });
    }

    /** i18n key → resolved string; falls back to the raw string on a miss. */
    private resolveI18n(key: string, values?: Record<string, unknown> | null): string {
        if (!key) return '';
        // Cast: i18next.t is strongly typed to known keys, but these may be
        // dynamic keys OR already-resolved freeform strings. `values` fills the
        // key's {{placeholders}}: without them the reader saw the braces.
        const resolved = (i18next.t as unknown as (k: string, o?: Record<string, unknown>) => string)(
            key,
            values ?? undefined,
        );
        return typeof resolved === 'string' && resolved.length > 0 ? resolved : key;
    }

    /**
     * Initialize the toast manager with a toast instance from useToast()
     * This should be called early in the app lifecycle from a React component
     */
    setToastInstance(toast: ToastFunction) {
        this.toastInstance = toast;
        closeToastsOnLanguageSwitch();
    }

    /**
     * Check if enough time has passed since the last error toast
     * Prevents toast spam when multiple requests fail simultaneously
     */
    private shouldShowToast(): boolean {
        const now = Date.now();
        if (now - this.lastErrorTime < this.DEBOUNCE_DURATION) {
            return false;
        }
        this.lastErrorTime = now;
        return true;
    }

    /**
     * Show a network error toast with a user-friendly message
     * Automatically debounced to prevent spam
     */
    showNetworkError(customMessage?: string) {
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            return;
        }

        if (!this.shouldShowToast()) {
            logger.info('[ToastManager] Skipping duplicate error toast (debounced)');
            return;
        }

        const message = customMessage || i18next.t('errors.networkErrorBody');
        this.showPlainToast('error', i18next.t('errors.networkErrorTitle'), message, 4000);
    }

    /** Shared renderer for the simple title (+ body) toasts. Required at call time, like every toast module here. */
    private showPlainToast(tone: ToastTone, title: string, message: string | undefined, duration: number, id?: string) {
        const React = require('react');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const MeraToast = require('@/components/custom/toast/MeraToast').default;
        this.toastInstance!.show({
            id,
            duration,
            render: () => React.createElement(MeraToast, { tone, title, body: message || undefined }),
        });
    }

    /**
     * Show a generic error toast
     * Automatically debounced to prevent spam
     */
    showError(title: string, message: string) {
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            return;
        }

        if (!this.shouldShowToast()) {
            logger.info('[ToastManager] Skipping duplicate error toast (debounced)');
            return;
        }

        this.showPlainToast('error', title, message, 4000);
    }

    /**
     * Show a success toast
     */
    showSuccess(title: string, message: string) {
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            return;
        }

        this.showPlainToast('success', title, message, 3000);
    }

    /**
     * Show a neutral informational toast (e.g. a tab-name hint on long-press).
     * Not debounced — these are short-lived, low-frequency UI hints, not error
     * spam. `message` is optional since some hints are label-only.
     */
    showInfo(title: string, message?: string, id?: string) {
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            return;
        }

        this.showPlainToast('info', title, message, TOAST_MIN_DURATION_MS, id);
    }

    /**
     * THE undo toast: every "done, with Undo" confirmation goes through here so
     * they all look the same (`components/custom/toast/UndoToast.tsx`, the
     * green check card). The feedback leaf uses it after applying persona
     * mutations; the ••• menu's "Fewer from <source>" should too. Lives here so
     * the caller need not be a React component, and so the toast modules are
     * `require`d only when a toast is actually shown.
     *
     * Undo swaps this card in place to `undoneTitle` and holds it
     * `UNDONE_HOLD_MS`, then it leaves; with no `undoneTitle` it just closes.
     * `onUndo` may return (or resolve to) `false` to say the undo was REFUSED
     * (a newer change owns the value), and a throw counts as refused: the card
     * closes and claims nothing, since "Change undone" would be false.
     * Not debounced: each applied change is a distinct event.
     */
    showUndoToast(opts: {
        title: string;
        body?: string;
        undoLabel: string;
        undoneTitle?: string;
        /** Defaults to `feedback-undo`, the id the harness runbooks address. */
        undoTestID?: string;
        onUndo: () => void | boolean | Promise<void | boolean>;
        /** Runs once when the card leaves, Undo tapped or not; also at once when
         *  no card can show. Errors are logged. Pass `commitPurge` from a
         *  Not preferred write here. */
        onClosed?: () => void | Promise<void>;
    }) {
        const closed = async () => {
            try {
                await opts.onClosed?.();
            } catch (err) {
                logger.captureException(err, {
                    tags: { component: 'ToastManager', method: 'showUndoToast.closed' },
                });
            }
        };
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            void closed();
            return;
        }

        const React = require('react');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const UndoToast = require('@/components/custom/toast/UndoToast').default;

        // The swap outlives any one mount: the deck's exit clone is a fresh render.
        let undone = false;
        let pressed = false;
        const id = this.toastInstance.show({
            duration: 6000,
            onClosed: () => void closed(),
            render: () =>
                React.createElement(UndoToast, {
                    title: opts.title,
                    body: opts.body,
                    undoLabel: opts.undoLabel,
                    undoneTitle: opts.undoneTitle,
                    undoTestID: opts.undoTestID ?? 'feedback-undo',
                    undone,
                    onUndo: async () => {
                        if (pressed) return false;
                        pressed = true;
                        // Hold the card while the undo runs: a late tap must still end on "Change undone".
                        rearm(id, UNDO_PENDING_MS);
                        let done: void | boolean = false;
                        try {
                            done = await opts.onUndo();
                        } catch (err) {
                            logger.captureException(err, {
                                tags: { component: 'ToastManager', method: 'showUndoToast.undo' },
                            });
                        }
                        undone = !!opts.undoneTitle && done !== false;
                        if (undone) rearm(id, UNDONE_HOLD_MS);
                        else this.toastInstance?.close(id);
                        return undone;
                    },
                }),
        });
    }

    /**
     * Notification-center-backed toast. First writes a persistent notification
     * row (so the You tab dot lights via the reactive observeUnreadCount),
     * then shows a transient toast that flies into the You tab.
     *
     * The RAW i18n key strings are stored in the notification row so the panel
     * re-resolves them with the current locale; the toast itself resolves them
     * now (via i18next.t) for immediate display. NOT debounced — each call is a
     * distinct event, and this transient toast always renders regardless of
     * `opts.dedupeDaily`.
     *
     * `opts.dedupeDaily` (opt-in, default off) only gates step 1 — the
     * persisted notification-center row — via `notify()`'s same-day
     * `(type, source)` dedupe. It exists for callers whose upstream trigger
     * can retrigger the SAME event repeatedly in one day (e.g. a 60s
     * scheduler re-arm), not for callers where a same-day repeat is a
     * genuinely distinct event.
     */
    async showNotifiedToast(opts: NotifiedToastOptions) {
        // 1. Persist the row (raw keys). Dynamic import avoids a load-time cycle
        // (notification-service → database → …). Failure is non-fatal.
        let row: unknown = null;
        try {
            const { notify } = await import('@/lib/database/services/notification-service');
            row = await notify({
                type: opts.type,
                title: opts.title,
                body: opts.body,
                icon: opts.icon ?? null,
                context: opts.context ?? null,
                actions: opts.actions ?? null,
                source: opts.source,
                dedupeDaily: opts.dedupeDaily,
                replaces: opts.replaces,
            });
        } catch (err) {
            logger.captureException(err, {
                tags: { component: 'ToastManager', method: 'showNotifiedToast.notify' },
            });
        }

        // 2. Show the transient toast for that row (null when the write failed).
        this.showNotifiedRowToast(row, opts);
    }

    /**
     * The notified toast for an inbox row that is already written: mera-news-client writes the row
     * itself, then asks the app (lib/app-host.ts) to show this. `row` is null when the write failed.
     */
    showNotifiedRowToast(row: unknown, opts: NotifiedToastOptions) {
        // Its one button runs the row's first action (one handler for both,
        // components/custom/notifications/notification-actions.ts).
        const first = opts.actions?.[0];
        this.showNoticeToast({
            title: this.resolveI18n(opts.title, opts.context),
            body: this.resolveI18n(opts.body, opts.context),
            type: opts.type,
            context: opts.context,
            fly: opts.fly,
            button:
                row && first
                    ? {
                          label: this.resolveI18n(first.labelKey ?? first.label ?? first.id),
                          undoes: UNDOING_ACTIONS.has(first.id),
                          onPress: () => {
                              // eslint-disable-next-line @typescript-eslint/no-require-imports
                              const actions = require('@/components/custom/notifications/notification-actions');
                              void actions.runNotificationAction(row, first);
                          },
                      }
                    : undefined,
        });
    }

    /**
     * The notified toast's card with NO inbox row: for a notice whose row was
     * already written (the "Mera updated" toast after an update applied).
     * `title` and `body` are display text, already translated; `type` (and a
     * fact check's `context`) picks the tone and glyph (`notice-tone.ts`). The
     * button closes the card after its own `onPress`.
     */
    showNoticeToast(opts: {
        title: string;
        body?: string;
        type: string;
        context?: Record<string, unknown> | null;
        button?: { label: string; onPress: () => void; undoes?: boolean };
        fly?: boolean;
    }) {
        if (!this.toastInstance) {
            logger.warn('[ToastManager] Toast instance not initialized. Call setToastInstance() first.');
            return;
        }
        this.refreshReduceMotion(); // keep the cached flag fresh for next time

        const React = require('react');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const notifiedToastModule = require('@/components/custom/notifications/NotifiedToast');
        const NotifiedToast = notifiedToastModule.default;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { noticeLook } = require('@/components/custom/toast/notice-tone') as typeof import('@/components/custom/toast/notice-tone');
        const look = noticeLook(opts.type, opts.context);

        const { title, body = '' } = opts;
        // With a screen reader on, a notice stays until dismissed: a timed exit
        // can take it away mid-sentence. The card's title speaks it, once.
        const persistent = this.screenReader;

        let toastId = '';
        const button = opts.button
            ? {
                  label: opts.button.label,
                  undoes: opts.button.undoes,
                  onPress: () => {
                      opts.button!.onPress();
                      if (toastId) this.toastInstance?.close(toastId);
                  },
                  skipLabel: this.resolveI18n('tutorials.skip'),
                  onSkip: () => {
                      if (toastId) this.toastInstance?.close(toastId);
                  },
              }
            : undefined;

        toastId = this.toastInstance.show({
            // Match the toast's lifetime to the animation EXACTLY. NotifiedToast
            // holds fully opaque (so it can be READ) and only then leaves. Too
            // short and it is torn off mid-flight; too long and an invisible
            // toast stays mounted over the UI after the animation has finished.
            // No own fade: it only holds, and the deck's own exit fades it.
            duration: persistent
                ? null
                : opts.fly === false
                  ? notifiedToastModule.NOTIFIED_TOAST_HOLD_MS
                  : notifiedToastModule.notifiedToastDurationMs(),
            render: () =>
                React.createElement(NotifiedToast, {
                    // Set by show() before the deck first renders the card.
                    toastId,
                    title,
                    body,
                    tone: look.tone,
                    icon: look.icon,
                    persistent,
                    button,
                    fly: opts.fly !== false,
                }),
        });
    }

    /**
     * Reset debounce timer (useful for testing)
     */
    resetDebounce() {
        this.lastErrorTime = 0;
    }
}

// Export singleton instance
export const toastManager = new ToastManager();
