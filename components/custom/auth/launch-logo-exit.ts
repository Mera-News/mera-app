import type { MeraAi } from '@/lib/subscription/use-mera-ai';

/**
 * How the cold-launch logo leaves. It flies into the Mera button only when the
 * button will show (meraButtonVisible: only for 'on'); Free and 'unknown' have
 * no button, so it fades where it stands. With motion off nothing moves either.
 */
export function launchLogoExit(meraAi: MeraAi, motionAllowed: boolean): 'fly' | 'fade' {
  return meraAi === 'on' && motionAllowed ? 'fly' : 'fade';
}
