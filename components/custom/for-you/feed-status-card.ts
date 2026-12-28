// The Feed's ONE counts card (owner) is the FIRST item of the Feed list, in
// both views, so a page swipe carries it like any card. It shows whenever the
// Feed has suggestions, is empty past a run, or has an issue (the limit, a
// scoring error, a failed refresh), and
// ALWAYS starts collapsed (owner): only the reader's tap opens it. Its
// open/closed state lives here.

import type { StorySort } from '@/components/custom/feed/story-order';
import { create } from 'zustand';

/** `mera`: the Feed's own order (feed-entries `layoutFeed`). */
export type FeedSort = 'mera' | StorySort;

interface FeedStatusCardState {
    readonly expanded: boolean;
    /** Articles Mera has not read: written by the mounted Feed,
     *  null otherwise (unmounted). The
     *  limited sentence names it only when it is a number. */
    readonly notReadWaiting: number | null;
    /** The reader's order, for this run of the app only: a relaunch opens on Picked by Mera. */
    readonly sort: FeedSort;
}

export const useFeedStatusCard = create<FeedStatusCardState>()(() => ({
    expanded: false,
    notReadWaiting: null,
    sort: 'mera',
}));

export const useNotReadWaiting = (): number | null => useFeedStatusCard((s) => s.notReadWaiting);

export function setNotReadWaiting(n: number | null): void {
    if (useFeedStatusCard.getState().notReadWaiting !== n) useFeedStatusCard.setState({ notReadWaiting: n });
}

export function setFeedSort(sort: FeedSort): void {
    useFeedStatusCard.setState({ sort });
}

/** Whether the Feed list leads with the card. */
export function statsCardShown(i: { issue: boolean; empty: boolean; hasRows: boolean }): boolean {
    return i.issue || i.empty || i.hasRows;
}

/** Whether an empty Feed shows the first-sync processing scene: no run has finished and no issue is current. */
export function showsProcessingScene(i: { runFinished: boolean; issue: boolean }): boolean {
    return !i.runFinished && !i.issue;
}

export function setStatusCardExpanded(expanded: boolean): void {
    useFeedStatusCard.setState({ expanded });
}

/** The reader left the Feed page: the card comes back collapsed. */
export function resetStatusCard(): void {
    useFeedStatusCard.setState({ expanded: false });
}
