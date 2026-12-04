// Read-only questions about on-device language packs (modules/expo-lang-packs).
// The native module is resolved lazily, inside each function: a module-scope native import can
// stop an older binary booting. A missing module means 'unsupported' / null, never a throw.

import { requireOptionalNativeModule } from 'expo-modules-core';

export type PackStatus = 'installed' | 'downloadable' | 'unsupported';

interface NativeLangPacks {
  status(source: string, target: string): Promise<PackStatus>;
  detect(sample: string): Promise<string | null>;
  mlkitLanguages(): string[];
  downloadedModels(): Promise<string[]>;
  downloadModel(code: string): Promise<void>;
  deleteModel(code: string): Promise<void>;
  addListener?(event: 'onModelProgress', cb: (e: { code: string; fraction: number }) => void): { remove(): void };
  mlkitTranslate(texts: string[], source: string, target: string): Promise<string[]>;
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

// ML Kit models: codes are ML Kit's own ('zh', 'pt', 'en'). A build without the module or without ML Kit
// (the arm64 simulator) lists no languages, and every call that needs a model rejects.

export function mlkitLanguages(): string[] {
  try {
    return native()?.mlkitLanguages() ?? [];
  } catch {
    return [];
  }
}

export async function downloadedModels(): Promise<string[]> {
  try {
    return (await native()?.downloadedModels()) ?? [];
  } catch {
    return [];
  }
}

const required = (): NativeLangPacks => {
  const m = native();
  if (!m) throw new Error('Language models are not in this build');
  return m;
};

export const downloadModel = (code: string): Promise<void> => Promise.resolve().then(() => required().downloadModel(code));
export const deleteModel = (code: string): Promise<void> => Promise.resolve().then(() => required().deleteModel(code));
export const mlkitTranslate = (texts: string[], source: string, target: string): Promise<string[]> =>
  Promise.resolve().then(() => required().mlkitTranslate(texts, source, target));

// Fractions only arrive on builds with a real progress source; elsewhere this is a no-op.
export function subscribeModelProgress(cb: (code: string, fraction: number) => void): () => void {
  try {
    const sub = native()?.addListener?.('onModelProgress', (e) => cb(e.code, e.fraction));
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
