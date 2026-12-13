import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import type { BrowserTranslationMode } from '@/lib/browser/site-keep';

/** Pure form: "On this phone" processing (cloud not allowed) wins over the stored choice. */
export const effectiveTranslationMode = (stored: BrowserTranslationMode | 'cloud', onDevice: boolean): BrowserTranslationMode =>
  stored === 'device' || onDevice ? 'device' : 'hybrid';

/** Where pages translate right now: feeds the translator, the chip glyph and the settings rows. */
export const useEffectiveTranslationMode = (): BrowserTranslationMode => {
  const stored = useBrowserSettingsStore((s) => s.translationMode);
  const onDevice = useMeraProtocolStore((s) => s.processingMode === ProcessingMode.OnDevice);
  return effectiveTranslationMode(stored, onDevice);
};
