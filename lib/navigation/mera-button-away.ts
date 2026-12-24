import { create } from 'zustand';

/** The reader is scrolling down a list or an article: the Mera button steps out of the way, and
 *  comes back with a short scroll up, at the top, or on another screen (MeraButtonHost). */
const useStore = create<{ away: boolean }>(() => ({ away: false }));

export function setMeraButtonAway(away: boolean): void {
  if (useStore.getState().away !== away) useStore.setState({ away });
}

export function useMeraButtonAway(): boolean {
  return useStore((s) => s.away);
}
