// The language models ML Kit translates with, on the phone: which are there, getting one, getting
// them all, deleting one. Page and feed translation call getModel and never show a prompt.
// The one reader that stays on Apple's Translation framework is a Traditional Chinese app on iOS
// (ML Kit's one Chinese model writes Simplified): usesMlKit is false there.

import { Platform } from 'react-native';
import { create } from 'zustand';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import * as native from '@/lib/lang-packs';

export type ModelState = 'onPhone' | 'getting' | 'missing';

// shortcut: Google documents about 30 MB a model and no download was measured; replace with the measured size.
export const MODEL_BYTES = 30_000_000;

/** Device-local: never synced or backed up. */
export const BULK_SETTING_KEY = 'translation_models_bulk';

export const useLanguageModels = create<{ states: Record<string, ModelState>; bulk: boolean }>(() => ({ states: {}, bulk: false }));

const set = (patch: Record<string, ModelState>) => useLanguageModels.setState((s) => ({ states: { ...s.states, ...patch } }));

// The settings table reaches the database, so it loads at call time (the card graph stays jest-safe).
const settings = () => require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');

/** False only for Traditional Chinese on iOS, which stays on Apple's Translation framework. */
export function usesMlKit(appLanguage: string): boolean {
  return !(Platform.OS === 'ios' && (canonicalizeLanguageCode(appLanguage) ?? appLanguage) === 'zh-Hant');
}

/** Whether this build has ML Kit at all (an older binary and the arm64 simulator do not). */
export const mlkitAvailable = (): boolean => native.mlkitLanguages().length > 0;

/** 'zh-Hans' -> 'zh', 'pt-BR' -> 'pt'; null when ML Kit cannot do it. */
export function mlkitCodeOf(code: string): string | null {
  const primary = primarySubtag(canonicalizeLanguageCode(code) ?? code);
  return native.mlkitLanguages().includes(primary) ? primary : null;
}

export const allModelCodes = (): string[] => native.mlkitLanguages();

/** The app language's model and English, which ML Kit pivots every other pair through. Never deleted. */
export function requiredModels(appLanguage: string): string[] {
  const own = mlkitCodeOf(appLanguage);
  return [...new Set([...(own ? [own] : []), 'en'])];
}

export const missingDownloadBytes = (): number =>
  allModelCodes().filter((c) => useLanguageModels.getState().states[c] !== 'onPhone').length * MODEL_BYTES;

export async function refreshModels(): Promise<void> {
  const have = new Set(await native.downloadedModels());
  const cur = useLanguageModels.getState().states;
  const next: Record<string, ModelState> = {};
  for (const c of allModelCodes()) next[c] = have.has(c) ? 'onPhone' : cur[c] === 'getting' ? 'getting' : 'missing';
  set(next);
}

// One download at a time, and a model asked for twice joins the first ask.
let chain: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<boolean>>();

export function getModel(code: string): Promise<boolean> {
  if (useLanguageModels.getState().states[code] === 'onPhone') return Promise.resolve(true);
  const open = inFlight.get(code);
  if (open) return open;
  set({ [code]: 'getting' });
  const job = chain.then(async () => {
    try {
      // The store may not have been read yet: never fetch what the phone already holds.
      if (!(await native.downloadedModels()).includes(code)) await native.downloadModel(code);
      set({ [code]: 'onPhone' });
      return true;
    } catch {
      set({ [code]: 'missing' });
      return false;
    } finally {
      inFlight.delete(code);
    }
  });
  chain = job;
  inFlight.set(code, job);
  return job;
}

/** Every model a pair needs, English included. True once all are on the phone. */
export async function getModels(codes: string[]): Promise<boolean> {
  const need = [...new Set([...codes, 'en'])];
  return (await Promise.all(need.map(getModel))).every(Boolean);
}

export const modelsOnPhone = (codes: string[]): boolean => [...new Set([...codes, 'en'])].every((c) => useLanguageModels.getState().states[c] === 'onPhone');

async function finishBulkWhenComplete(): Promise<void> {
  await refreshModels();
  if (allModelCodes().every((c) => useLanguageModels.getState().states[c] === 'onPhone')) {
    useLanguageModels.setState({ bulk: false });
    await settings().setSetting(BULK_SETTING_KEY, '0').catch(() => {});
  }
}

function queueMissing(): void {
  const jobs = allModelCodes().filter((c) => useLanguageModels.getState().states[c] !== 'onPhone').map(getModel);
  void Promise.all(jobs).then(finishBulkWhenComplete, () => {});
}

export function getAllModels(): void {
  useLanguageModels.setState({ bulk: true });
  void (async () => {
    await settings().setSetting(BULK_SETTING_KEY, '1').catch(() => {});
    await refreshModels();
    queueMissing();
  })();
}

/** Called once at launch: a Download all that did not finish carries on. */
export function resumeBulkOnLaunch(): void {
  void (async () => {
    try {
      await refreshModels();
      if ((await settings().getSetting(BULK_SETTING_KEY)) !== '1') return;
      useLanguageModels.setState({ bulk: true });
      queueMissing();
    } catch {}
  })();
}

export async function deleteModel(code: string): Promise<void> {
  const { useAppLanguageStore } = require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store');
  if (requiredModels(useAppLanguageStore.getState().appLanguage).includes(code)) return;
  await native.deleteModel(code);
  set({ [code]: 'missing' });
}

export const __resetLanguageModelsForTests = (): void => {
  chain = Promise.resolve();
  inFlight.clear();
  useLanguageModels.setState({ states: {}, bulk: false });
};
