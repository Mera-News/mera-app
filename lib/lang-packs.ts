// Read-only questions about on-device language packs (modules/expo-lang-packs).
// The native module is resolved lazily, inside each function: a module-scope native import can
// stop an older binary booting. A missing module means 'unsupported' / null, never a throw.

import { requireOptionalNativeModule } from 'expo-modules-core';

export type PackStatus = 'installed' | 'downloadable' | 'unsupported';

interface NativeLangPacks {
  status(source: string, target: string): Promise<PackStatus>;
  detect(sample: string): Promise<string | null>;
}

const native = (): NativeLangPacks | null =>
  requireOptionalNativeModule<NativeLangPacks>('MeraLangPacks');

export async function langPackStatus(source: string, target: string): Promise<PackStatus> {
  try {
    return (await native()?.status(source, target)) ?? 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export async function detectLanguage(sample: string): Promise<string | null> {
  try {
    return (await native()?.detect(sample)) ?? null;
  } catch {
    return null;
  }
}
