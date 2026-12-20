import { useMeraAi } from '@/lib/subscription/use-mera-ai';

/** Chat is Mera AI: the Mera Protocol screen hides its chat group for Free. `unknown` never hides. */
export function useShowChatGroup(): boolean {
  return useMeraAi() !== 'off';
}
