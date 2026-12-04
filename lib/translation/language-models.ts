// The language models ML Kit translates with, on the phone: which are there, getting one, getting
// them all, deleting one. Page and feed translation call getModel and never show a prompt.
// The one reader that stays on Apple's Translation framework is a Traditional Chinese app on iOS
// (ML Kit's one Chinese model writes Simplified): usesMlKit is false there.

import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import * as native from '@/lib/lang-packs';

export type ModelState = 'onPhone' | 'getting' | 'missing';

// shortcut: Google documents about 30 MB a model and no download was measured; replace with the measured size.
export const MODEL_BYTES = 30_000_000;

/** Device-local: never synced or backed up. */
export const BULK_SETTING_KEY = 'translation_models_bulk';

/** What a run of downloads came to, for the download toast. `seq` rises with every new outcome. */
export interface ModelOutcome {
  seq: number;
  kind: 'ready' | 'failed' | 'allReady' | 'allFailed';
  /** The language the outcome names; null for allReady. */
  code: string | null;
  /** Every model that failed, so Try again fetches them all (English too). */
  codes: string[];
  /** The app language the toast is written in (the language just picked); null for the app's own. */
  lng: string | null;
}

export interface ModelsState {
  states: Record<string, ModelState>;
  bulk: boolean;
  /** The codes of the Download all in progress (done = those on the phone); empty when none runs. */
  bulkCodes: string[];
  /** The model downloading right now. */
  current: string | null;
  /** Every model asked for in the run that is going (cleared when the queue drains). */
  run: string[];
  outcome: ModelOutcome | null;
  /** Latest download fraction (0..1) per model code, while it downloads. */
  progress: Record<string, number>;
  /** The app language just picked: its download toast speaks that language, not the one being left. */
  switchTo: string | null;
}

const initialState = (): ModelsState => ({
  states: {},
  bulk: false,
  bulkCodes: [],
  current: null,
  run: [],
  outcome: null,
  progress: {},
  switchTo: null,
});

/** How far the run (or Download all) is: models on the phone plus the share of the one downloading. Null while nothing is known. */
export function runFraction(s: ModelsState): number | null {
  const codes = s.bulkCodes.length > 0 ? s.bulkCodes : s.run;
  if (codes.length === 0) return null;
  const done = codes.filter((c) => s.states[c] === 'onPhone').length;
  const part = s.current && codes.includes(s.current) ? s.progress[s.current] : undefined;
  if (part === undefined && done === 0) return null;
  return Math.min(1, (done + (part ?? 0)) / codes.length);
}

/** The switch loaders' fraction: only the models the picked language needs, so Download all's other models do not dilute it. */
export function switchFraction(s: ModelsState, code: string): number | null {
  const needed = requiredModels(code);
  return runFraction({ ...s, bulkCodes: [], run: s.run.filter((c) => needed.includes(c)) });
}

export const useLanguageModels = create<ModelsState>(initialState);

const set = (patch: Record<string, ModelState>) => useLanguageModels.setState((s) => ({ states: { ...s.states, ...patch } }));

let outcomeSeq = 0;
const emit = (kind: ModelOutcome['kind'], code: string | null, codes: string[] = []) =>
  useLanguageModels.setState((s) => ({ outcome: { seq: ++outcomeSeq, kind, code, codes, lng: s.switchTo } }));

let unsubscribeProgress: (() => void) | null = null;
// Lazily, on the first download: an older binary or jest has no event, and the subscribe is then a no-op.
const watchProgress = () => {
  unsubscribeProgress ??=
    native.subscribeModelProgress?.((code, fraction) => {
      if (useLanguageModels.getState().states[code] === 'getting') useLanguageModels.setState((s) => ({ progress: { ...s.progress, [code]: fraction } }));
    }) ?? null;
};

/** Called by the two language picks before their downloads start; a model already on the phone starts no run, so it is not noted. */
export function noteSwitchTarget(code: string | null): void {
  const model = code ? mlkitCodeOf(code) : null;
  const { states } = useLanguageModels.getState();
  const needs = model !== null && ['en', model].some((c) => states[c] !== 'onPhone');
  useLanguageModels.setState({ switchTo: code && needs ? code : null });
}
// What each model of the current run came to; 'en' pivots with another language, so it only names a run it is alone in.
const results = new Map<string, boolean>();
const nameOf = (codes: string[]) => codes.find((c) => c !== 'en') ?? codes[0];

function finishRun(): void {
  const { bulkCodes, states } = useLanguageModels.getState();
  if (bulkCodes.length > 0) {
    const missing = bulkCodes.find((c) => states[c] !== 'onPhone');
    if (missing) emit('allFailed', missing);
    else emit('allReady', null);
    useLanguageModels.setState({ bulkCodes: [] });
  } else if (results.size > 0) {
    const failed = [...results].filter(([, ok]) => !ok).map(([c]) => c);
    if (failed.length > 0) emit('failed', nameOf(failed), failed);
    else emit('ready', nameOf([...results.keys()]));
  }
  results.clear();
  useLanguageModels.setState({ run: [], switchTo: null });
}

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

/** The language comes onto the phone with no Apple sheet (Android, or ML Kit on iOS): a loader and a retry, not a notice. */
export const downloadsSilently = (code: string): boolean => Platform.OS === 'android' || (usesMlKit(code) && mlkitAvailable());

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

// One download at a time, from a queue the reader's own asks jump to the front of: a page or the feed
// never waits behind Download all. A model asked for twice joins the first ask.
/** A download that neither succeeds nor fails in this long is given up on, so one stall never holds the queue. */
const DOWNLOAD_CEILING_MS = 10 * 60 * 1000;

interface Job {
  promise: Promise<boolean>;
  settle: (ok: boolean) => void;
  running: boolean;
}
const jobs = new Map<string, Job>();
const queue: string[] = [];
let working = false;
let ceilingMs = DOWNLOAD_CEILING_MS;
let generation = 0;

async function download(code: string, live: () => boolean): Promise<boolean> {
  const mark = (state: ModelState) => {
    if (!live()) return;
    useLanguageModels.setState((s) => {
      const { [code]: _gone, ...progress } = s.progress;
      return { states: { ...s.states, [code]: state }, progress };
    });
  };
  try {
    // The store may not have been read yet: never fetch what the phone already holds.
    if (!(await native.downloadedModels()).includes(code)) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>((r) => (timer = setTimeout(() => r('late'), ceilingMs)));
      const dl = native.downloadModel(code).then(() => 'ok' as const);
      dl.catch(() => {}); // a rejection after the ceiling won must not surface as an unhandled one
      const got = await Promise.race([dl, late]);
      clearTimeout(timer);
      if (got === 'late' && !(await native.downloadedModels()).includes(code)) {
        mark('missing');
        return false;
      }
    }
    mark('onPhone');
    return true;
  } catch {
    mark('missing');
    return false;
  }
}

async function work(): Promise<void> {
  if (working) return;
  working = true;
  const g = generation;
  const live = () => g === generation;
  while (live() && queue.length > 0) {
    const code = queue.shift() as string;
    const job = jobs.get(code);
    if (!job) continue;
    job.running = true;
    useLanguageModels.setState({ current: code });
    const ok = await download(code, live);
    if (!live()) return;
    results.set(code, ok);
    jobs.delete(code);
    job.settle(ok);
  }
  if (live()) {
    working = false;
    useLanguageModels.setState({ current: null });
    finishRun();
  }
}

/** `urgent`: the reader is waiting on it (a page, the feed, a tap), so it goes ahead of Download all. */
export function getModel(code: string, opts: { urgent?: boolean } = {}): Promise<boolean> {
  if (useLanguageModels.getState().states[code] === 'onPhone') return Promise.resolve(true);
  const open = jobs.get(code);
  if (open) {
    const at = queue.indexOf(code);
    if (opts.urgent && at > 0) {
      queue.splice(at, 1);
      queue.unshift(code);
    }
    return open.promise;
  }
  watchProgress();
  let settle: (ok: boolean) => void = () => {};
  const promise = new Promise<boolean>((r) => (settle = r));
  jobs.set(code, { promise, settle, running: false });
  set({ [code]: 'getting' });
  useLanguageModels.setState((s) => ({ run: [...s.run, code] }));
  if (opts.urgent) queue.unshift(code);
  else queue.push(code);
  void work();
  return promise;
}

/** Every model a pair needs, English included. True once all are on the phone. */
export async function getModels(codes: string[]): Promise<boolean> {
  const need = [...new Set([...codes, 'en'])];
  return (await Promise.all(need.map((c) => getModel(c, { urgent: true })))).every(Boolean);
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
  const missing = allModelCodes().filter((c) => useLanguageModels.getState().states[c] !== 'onPhone');
  useLanguageModels.setState({ bulkCodes: missing });
  const jobs = missing.map((c) => getModel(c));
  void Promise.all(jobs).then(finishBulkWhenComplete, () => {});
}

function getRequired(appLanguage: string): void {
  if (appLanguage === 'en' || !usesMlKit(appLanguage) || !mlkitAvailable()) return;
  void refreshModels().then(() => getModels(requiredModels(appLanguage))).catch(() => {});
}

let foregroundWatch: { remove: () => void } | null = null;

/**
 * At launch: the app language's models, so the feed and the first page translate without waiting.
 * A download that failed (offline, the ceiling) is asked again each time the app comes to the front,
 * or the feed would stay English until the process ends.
 */
export function getRequiredModelsOnLaunch(appLanguage: string): void {
  getRequired(appLanguage);
  foregroundWatch ??= AppState.addEventListener('change', (next) => {
    if (next !== 'active') return;
    const { useAppLanguageStore } = require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store');
    const lang = useAppLanguageStore.getState().appLanguage;
    if (lang !== 'en' && usesMlKit(lang) && mlkitAvailable() && !modelsOnPhone(requiredModels(lang))) getRequired(lang);
  });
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

export const __setDownloadCeilingForTests = (ms: number): void => {
  ceilingMs = ms;
};

export const __resetLanguageModelsForTests = (): void => {
  generation++;
  working = false;
  queue.length = 0;
  jobs.clear();
  ceilingMs = DOWNLOAD_CEILING_MS;
  foregroundWatch?.remove();
  foregroundWatch = null;
  unsubscribeProgress?.();
  unsubscribeProgress = null;
  results.clear();
  outcomeSeq = 0;
  useLanguageModels.setState(initialState());
};
