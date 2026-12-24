// Who may open the live chat (a person on the team, through Intercom): paid and trial readers
// (owner). A plan not yet known counts as paid, so a payer is never locked out, and a blocked reader
// keeps it. Everyone else reaches the team by email. Apart from lib/intercom so a card can ask
// without loading the native SDK.
import { useUserStore } from '@/lib/stores/user-store';
import { getPlanAi, usePlanAi } from '@/lib/subscription/use-mera-ai';

const blocked = (s: ReturnType<typeof useUserStore.getState>): boolean => !!s.userPersona?.blockedByLlm;

export function liveChatAllowed(): boolean {
  return getPlanAi() !== 'off' || blocked(useUserStore.getState());
}

/** Reactive `liveChatAllowed`: a plan that starts or ends switches at once. */
export function useLiveChatAllowed(): boolean {
  const plan = usePlanAi();
  const isBlocked = useUserStore(blocked);
  return plan !== 'off' || isBlocked;
}
