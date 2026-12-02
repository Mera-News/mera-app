import type { ChatContext } from '@/lib/stores/floating-chat-store';

/**
 * The original welcome (`personaChat.introMessage`) and its four send-on-tap
 * chips open the chat from You > Profile and from the Feed (always, not only
 * while the reader has no facts). Every other entry keeps the page opener
 * (`meraIntro.*`) and its draft starters.
 */
export function usesOriginalWelcome(context: ChatContext, _hasFacts: boolean | null): boolean {
  if (context.kind !== 'persona') return false;
  if (context.page === 'profile') return true;
  return context.page === 'feed';
}

/** The welcome no longer depends on the facts read, so there is nothing to await. */
export function awaitsFactsRead(_context: ChatContext, _hasFacts: boolean | null): boolean {
  return false;
}
