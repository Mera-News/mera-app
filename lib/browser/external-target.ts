// What a page's open-another-app or download request is, in the words of the ask panel.

export type AskTarget = 'appStore' | 'googlePlay' | 'whatsapp' | 'phone' | 'messages' | 'email' | 'payment' | 'app' | 'signIn' | 'download';

/** These never reach Linking, tap or not: they read the phone's own files or other apps' content. */
const NEVER_OPEN = new Set(['file:', 'content:', 'intent:']);

const protocolOf = (url: string): string => /^([a-z][a-z0-9+.-]*:)/i.exec(url.trim())?.[1].toLowerCase() ?? '';

export const neverOpens = (url: string): boolean => NEVER_OPEN.has(protocolOf(url));

export function askTarget(url: string, reason: 'scheme' | 'handoff' | 'download'): AskTarget {
  if (reason === 'download') return 'download';
  if (reason === 'handoff') return 'signIn';
  const p = protocolOf(url);
  if (p === 'itms-apps:' || p === 'itms-appss:' || p === 'itms:') return 'appStore';
  if (p === 'market:') return 'googlePlay';
  if (p === 'whatsapp:') return 'whatsapp';
  if (p === 'tel:' || p === 'telprompt:') return 'phone';
  if (p === 'sms:' || p === 'smsto:') return 'messages';
  if (p === 'mailto:') return 'email';
  if (p === 'upi:') return 'payment';
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {}
  if (host === 'apps.apple.com' || host === 'itunes.apple.com') return 'appStore';
  if (host === 'play.google.com') return 'googlePlay';
  if (host === 'wa.me' || host === 'api.whatsapp.com') return 'whatsapp';
  return 'app';
}
