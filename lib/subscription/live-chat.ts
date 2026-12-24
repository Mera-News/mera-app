// Who may open the live chat (a person on the team, through Intercom): every reader, until the
// switch below turns it off for Free (owner). Then paid and trial readers keep it, a plan not yet
// known counts as paid so a payer is never locked out, a blocked reader keeps it, and Free reaches
// the team by email. Apart from lib/intercom so a card can ask without loading the native SDK.
//
// The switch: metadata `{"live_chat_free": false}` on the RevenueCat offering OFFERING_SUBSCRIPTION.
// Only the boolean false turns it off.
import { create } from 'zustand';
import { getOfferingSafe } from '@/lib/revenuecat';
import { useUserStore } from '@/lib/stores/user-store';
import { getPlanAi, usePlanAi } from '@/lib/subscription/use-mera-ai';

const useSwitch = create(() => ({ free: true }));

/** Does Free have live chat? */
export const freeHasLiveChat = (): boolean => useSwitch.getState().free;

/** Read the switch again (the SDK caches offerings on disk, so this also answers offline). No
 *  offering keeps the last answer. Never rejects. */
export async function refreshFreeLiveChat(): Promise<void> {
  const offering = await getOfferingSafe();
  if (offering) useSwitch.setState({ free: offering.metadata?.live_chat_free !== false });
}

const blocked = (s: ReturnType<typeof useUserStore.getState>): boolean => !!s.userPersona?.blockedByLlm;

export function liveChatAllowed(): boolean {
  return freeHasLiveChat() || getPlanAi() !== 'off' || blocked(useUserStore.getState());
}

/** Reactive `liveChatAllowed`: a plan or the switch changing shows at once. */
export function useLiveChatAllowed(): boolean {
  const free = useSwitch((s) => s.free);
  const plan = usePlanAi();
  const isBlocked = useUserStore(blocked);
  return free || plan !== 'off' || isBlocked;
}
