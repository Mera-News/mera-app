// What tapping an inbox row or its one button does. Shared by the inbox page
// (NotificationsScreen) and the notice's button (NotifiedToast), so a notice
// and its inbox row can never do different things.
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import type NotificationModel from '@/lib/database/models/Notification';
import { FACTS_ENDED, RESTORE_ENDED_FACTS, restoreEndedFacts } from '@/lib/database/services/fact-expiry';
import { deleteByTypes, markActioned, markRead } from '@/lib/database/services/notification-service';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';
import { APP_UPDATED, RESTART_FOR_UPDATE, UPDATE_AVAILABLE, restartForUpdate, useOpenUpdateNotes } from '@/lib/ota-notice';
import type { UpdateNote } from '@/lib/algorithms/update-notes';
import { getMeraAi } from '@/lib/subscription/use-mera-ai';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { isFeedbackRequestId } from '@/lib/stores/pending-notification-route';
import { router } from 'expo-router';
import i18next from 'i18next';
import { create } from 'zustand';

export type NotificationAction = { id: string; labelKey?: string; label?: string };

/** Written by lib/fact-check/fact-check-settled for a check this device asked for. */
export const FACT_CHECK_DONE = 'fact_check_done';
/** Written by lib/feedback-requests/feedback-request-sync, one per request. Its
 *  body is the question itself (free text, never an i18n key). */
export const FEEDBACK_REQUEST = 'feedback_request';

/**
 * Row types no longer written (owner Y11): the daily limit, a failed sync and
 * a finished migration. Rows written before live up to 90 days; the inbox
 * hides them. Also `move_to_phone`, the retired email move's offer: its copy
 * keys are gone, so a 1.3.5 row must never render, even before data-cleanup
 * deletes it.
 */
export const NOT_KEPT_NOTICE_TYPES: ReadonlySet<string> = new Set(['feed_info', 'sync_event', 'migration_done', 'move_to_phone']);

/**
 * The notification sheets (NotificationSheetHost, mounted once in the logged-in
 * layout). `updateReady` is the row an Update ready sheet acts on; it stays set
 * while the sheet slides away. `notesAt` is the App updated row's time for the
 * What's new sheet; null when the notes came from the "Mera updated" toast.
 * What's new itself opens through ota-notice's `useOpenUpdateNotes`. `factsEnded` is the
 * A fact ended row its Undo / Not now sheet acts on, kept the same way.
 */
export const useNotificationSheet = create<{
    updateReady: NotificationModel | null;
    updateReadyOpen: boolean;
    notesAt: Date | null;
    factsEnded: NotificationModel | null;
    factsEndedOpen: boolean;
}>(() => ({ updateReady: null, updateReadyOpen: false, notesAt: null, factsEnded: null, factsEndedOpen: false }));

/** Safe JSON.parse to an object; null on failure or empty. */
export function parseJson<T>(raw: string | null): T | null {
    if (!raw) return null;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

/** Actions that never open the chat. Anything else (recalibrate, add-fact-back, review-plan, an unknown
 *  id) ends in it, so Free (Mera AI off) is not offered those. A new non-chat action goes here. */
const NON_CHAT_ACTION_IDS: ReadonlySet<string> = new Set(['open-fact-check', 'review-hygiene', 'move-to-phone', RESTORE_ENDED_FACTS, RESTART_FOR_UPDATE]);

/** A row's actions as the reader is offered them: no chat action while Mera AI is off. */
export function shownActions(n: NotificationModel): NotificationAction[] {
    const all = parseJson<NotificationAction[]>(n.actionsJson) ?? [];
    return getMeraAi() === 'off' ? all.filter((a) => NON_CHAT_ACTION_IDS.has(a.id)) : all;
}

/** i18n key or raw text: i18next returns the key itself on a miss, which for
 *  free agent text IS the display text. */
export function resolveText(key: string, params?: Record<string, unknown>): string {
    if (!key) return '';
    const resolved = (i18next.t as unknown as (k: string, o?: Record<string, unknown>) => string)(key, params ?? {});
    return typeof resolved === 'string' ? resolved : key;
}

export function actionLabel(action: NotificationAction): string {
    return action.labelKey ? resolveText(action.labelKey) : action.label ?? action.id;
}

/** Opens the floating Mera chat pre-staged with a synthesized message. */
function openChatWith(message: string): void {
    useFloatingChatStore.getState().openArticleFeedback({ kind: 'persona' }, message);
}

/** A finished fact check opens its article through the same resolver an OS
 *  tap uses. Lazy: notification-service pulls in expo-notifications. */
async function openFactCheck(n: NotificationModel): Promise<void> {
    const context = parseJson<Record<string, unknown>>(n.contextJson) ?? {};
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { resolveNotificationRoute } = require('@/lib/notification-service') as typeof import('@/lib/notification-service');
    router.push(await resolveNotificationRoute({ ...context, type: FACT_CHECK_DONE }));
}

/** A tap on the row itself. */
export async function openNotification(n: NotificationModel): Promise<void> {
    try {
        await markRead(n.id);
    } catch (err) {
        logger.captureException(err, { tags: { component: 'notification-actions', method: 'markRead' } });
    }
    if (n.type === FACT_CHECK_DONE) {
        await openFactCheck(n);
        return;
    }
    // Before the chat fallback, which would open chat for this row (it
    // carries context). The modal shows the closed or answered state itself.
    if (n.type === FEEDBACK_REQUEST) {
        const id = parseJson<Record<string, unknown>>(n.contextJson)?.feedbackRequestId;
        if (isFeedbackRequestId(id)) router.push({ pathname: '/logged-in/feedback-request', params: { id } });
        return;
    }
    // Its context is the release notes, not something to ask chat about.
    if (n.type === APP_UPDATED) {
        // Actioned = its notes were seen; until then a newer update row carries them on.
        await markActioned(n.id).catch((err) =>
            logger.captureException(err, { tags: { component: 'notification-actions', method: 'markActioned' } }),
        );
        const notes = parseJson<{ notes?: UpdateNote[] }>(n.contextJson)?.notes;
        useNotificationSheet.setState({ notesAt: n.createdAt });
        useOpenUpdateNotes.setState({ open: true, notes: Array.isArray(notes) ? notes : [] });
        return;
    }
    if (!n.contextJson && !n.actionsJson) return; // informational: mark read only
    openChatWith(resolveText(n.body, parseJson<Record<string, unknown>>(n.contextJson) ?? undefined));
}

/** The row's one button (its first action). */
export async function runNotificationAction(n: NotificationModel, action: NotificationAction): Promise<void> {
    const wasActioned = n.status === 'actioned';
    try {
        await markActioned(n.id);
    } catch (err) {
        logger.captureException(err, { tags: { component: 'notification-actions', method: 'markActioned' } });
    }
    switch (action.id) {
        case 'open-fact-check':
            await openFactCheck(n);
            return;
        case 'recalibrate':
            // The calibration invitation, not the raw chip label; the in-chat
            // affordance runs the calibration on an explicit confirm.
            openChatWith(resolveText('calibration.chatIntro', parseJson<Record<string, unknown>>(n.contextJson) ?? undefined));
            return;
        case 'review-hygiene':
            // The suggestions are cards at the top of the inbox.
            navigateToPage('notifications');
            return;
        case 'add-fact-back': {
            // A draft in the composer, never sent: the reader rewords it and taps Send.
            const statement = parseJson<{ statement?: string }>(n.contextJson)?.statement ?? '';
            openMeraChat({ kind: 'persona' }, { draft: resolveText('notifications.factRemovedDraft', { statement }) });
            return;
        }
        case RESTORE_ENDED_FACTS: {
            // A second tap would save the facts twice.
            if (wasActioned) return;
            const restored = await restoreEndedFacts(parseJson<Record<string, unknown>>(n.contextJson) ?? {});
            if (restored) toastManager.showInfo(i18next.t('notifications.factsEndedRestored'));
            else toastManager.showInfo(i18next.t('notifications.factsEndedUndoGone'));
            return;
        }
        case 'review-plan':
            useFloatingChatStore.getState().openOptimisationPlan();
            return;
        case 'move-to-phone':
            // The retired email move (1.3.5 rows): nothing to open, the row just goes.
            await deleteByTypes(['move_to_phone']);
            return;
        case RESTART_FOR_UPDATE:
            await restartForUpdate();
            return;
        default:
            openChatWith(actionLabel(action));
    }
}

/**
 * An inbox row tap: one obvious action runs at once, the row's FIRST action
 * (hygiene opens the inbox's suggestions, calibration the recalibration chat, a
 * finished fact check its article, an optimisation plan the plan); a row with
 * no action (a feedback question, What's new) opens as before. A row that holds
 * a CHOICE opens a sheet instead: Update ready offers Restart or Not now, A fact
 * ended offers Undo or Not now. Their toast pills still act directly
 * (runNotificationAction).
 */
export async function tapNotification(n: NotificationModel): Promise<void> {
    if (n.type === UPDATE_AVAILABLE) {
        await markRead(n.id).catch((err: unknown) =>
            logger.captureException(err, { tags: { component: 'notification-actions', method: 'markRead' } }),
        );
        useNotificationSheet.setState({ updateReady: n, updateReadyOpen: true });
        return;
    }
    // Undo is a choice: a tap to read the row must not bring the facts back.
    if (n.type === FACTS_ENDED) {
        await markRead(n.id).catch((err: unknown) =>
            logger.captureException(err, { tags: { component: 'notification-actions', method: 'markRead' } }),
        );
        useNotificationSheet.setState({ factsEnded: n, factsEndedOpen: true });
        return;
    }
    const action = shownActions(n)[0];
    if (action) {
        await runNotificationAction(n, action);
        return;
    }
    // Free: the row's only actions were chat ones. Read it, open nothing.
    if ((parseJson<NotificationAction[]>(n.actionsJson) ?? []).length > 0) {
        await markRead(n.id).catch(() => undefined);
        return;
    }
    await openNotification(n);
}
