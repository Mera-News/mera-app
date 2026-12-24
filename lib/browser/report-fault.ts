import { FAULT_CAPS } from '@/lib/browser/browser-faults';
import logger from '@/lib/logger';

const sent = new Map<string, number>();

/** One browser fault to Sentry: a stage, an engine, counts and durations. Never an address, a site, a language, a
 *  title or page text: Mera keeps no record of what anyone reads. Nothing while the phone is offline. */
export function reportBrowserFault(message: string, extra: Record<string, string | number>): void {
  const { useNetworkStore } = require('@/lib/stores/network-store') as typeof import('@/lib/stores/network-store');
  const n = sent.get(message) ?? 0;
  if (useNetworkStore.getState().isConnected === false || n >= FAULT_CAPS[message]) return;
  sent.set(message, n + 1);
  logger.captureMessage(message, { level: 'error', extra });
}

export const __resetBrowserFaultsForTests = (): void => sent.clear();
