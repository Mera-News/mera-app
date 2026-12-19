// Which app sheet shows. Six entry points across four tabs and the ••• menu under every card open the
// same sheets, so one host (AppSheetHost, in the logged-in layout) draws them instead of a sheet
// per surface. An open while one shows or is still leaving is ignored (iOS refuses a Modal over one
// still leaving); the host clears the store once the sheet is gone.
import { create } from 'zustand';

import type { FeedbackSubject } from '@/components/custom/cards/feedback-subject';

export type AppSheet = { kind: 'fact' } | { kind: 'follow' }
    | { kind: 'follow-trending'; label: string }
    | { kind: 'follow-article'; subject: FeedbackSubject };

interface AppSheetState {
    sheet: AppSheet | null;
    /** Closing: the sheet is sliding away and still owns the slot. */
    closing: boolean;
}

export const useAppSheet = create<AppSheetState>(() => ({ sheet: null, closing: false }));

function open(sheet: AppSheet): void {
    if (useAppSheet.getState().sheet) return;
    useAppSheet.setState({ sheet, closing: false });
}

export const openAddFactSheet = () => open({ kind: 'fact' });
export const openFollowSheet = () => open({ kind: 'follow' });
export const openFollowTrendingSheet = (label: string) => open({ kind: 'follow-trending', label });
export const openFollowArticleSheet = (subject: FeedbackSubject) => open({ kind: 'follow-article', subject });

export function closeAppSheet(): void {
    if (useAppSheet.getState().sheet) useAppSheet.setState({ closing: true });
}

/** The sheet is fully gone: the slot is free. */
export function clearAppSheet(): void {
    useAppSheet.setState({ sheet: null, closing: false });
}
