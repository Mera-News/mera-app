// Model Manager: on-device model files (download, manifest, delete) and the ONE
// llama.rn context, which only ever holds Kev (the relevance model).
//
// The text is written by the phone's built-in model, out of process, so nothing
// is ever swapped: `decide` calls `_ensureLoaded` inside the llama lock, and Kev
// stays resident. A load never writes the UI modelState; only the public
// `initBaseModel` does.

import { Directory, File, Paths } from 'expo-file-system';
import * as RNFS from '@dr.pogodin/react-native-fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import {
  addNativeLogListener,
  initLlama,
  loadLlamaModelInfo,
  toggleNativeLog,
  type LlamaContext,
} from 'llama.rn';

import logger from '@/lib/logger';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { LOCAL_CONTEXT_TOKENS } from '@/lib/mera-protocol-toolkit/core/context-size';
import { holdRestart } from '@/lib/app-restart';
import { recordModelLoad } from './inference-stats';
import { withLlamaLock } from './llama-lock';
import { MODEL_CATALOG, RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { phoneAllowed } from './systemRequirements';
import { builtInAvailability } from './text-engine';
import { prewarm as prewarmNative } from '@/modules/mera-on-device-llm';
import type {
  BaseModelDownloadConfig,
  BaseModelManifest,
  ModelState,
} from '@/lib/mera-protocol-toolkit/types';

// ---------------------------------------------------------------------------
// Progress callback type
// ---------------------------------------------------------------------------

export type DownloadProgressInfo = {
  bytesWritten: number;
  contentLength: number;
  progress: number; // 0-100
};

/** Thrown when a load is asked for while processing is not set to on-device. */
export class LocalModelsOffError extends Error {
  constructor(message = 'On-device models are off while processing is set to cloud') {
    super(message);
    this.name = 'LocalModelsOffError';
  }
}

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------

let llamaContext: LlamaContext | null = null;
let currentModelState: ModelState | null = null;
let activeDownload: LegacyFileSystem.DownloadResumable | null = null;
let activeDownloadModelId: string | null = null;

const MODELS_DIR_NAME = 'mera-models';
const MANIFEST_FILE_NAME = 'manifest.json';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function getModelDir(modelId: string): Directory {
  return new Directory(Paths.cache, MODELS_DIR_NAME, modelId);
}

function getModelFile(modelId: string): File {
  return new File(Paths.cache, MODELS_DIR_NAME, modelId, 'model.gguf');
}

function getManifestFile(modelId: string): File {
  return new File(Paths.cache, MODELS_DIR_NAME, modelId, MANIFEST_FILE_NAME);
}

async function readManifest(modelId: string): Promise<BaseModelManifest | null> {
  const file = getManifestFile(modelId);
  if (!file.exists) return null;
  const text = await file.text();
  return JSON.parse(text) as BaseModelManifest;
}

async function writeManifest(manifest: BaseModelManifest): Promise<void> {
  const file = getManifestFile(manifest.modelId);
  await file.write(JSON.stringify(manifest));
}

/** The first four bytes of a GGUF file are the ASCII magic `GGUF`. */
async function hasGgufMagic(file: File): Promise<boolean> {
  const handle = file.open();
  try {
    const head = await handle.readBytes(4);
    return String.fromCharCode(...Array.from(head)) === 'GGUF';
  } finally {
    handle.close();
  }
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Resume data (an interrupted download continues instead of starting over)
// ---------------------------------------------------------------------------

const resumeKey = (modelId: string) => `mera_model_resume:${modelId}`;

async function readResumeData(modelId: string): Promise<string | undefined> {
  try {
    return (await AsyncStorage.getItem(resumeKey(modelId))) ?? undefined;
  } catch {
    return undefined;
  }
}

async function clearResumeData(modelId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(resumeKey(modelId));
  } catch {
    // best effort: a stale key is dropped at the next start when its file is gone
  }
}

/**
 * After a network failure: ask the task for its resume data and store it. With
 * none (expo only has it after a pause, which a dead task may not give) the
 * partial is deleted, since up to 2.7 GB of unusable bytes helps nobody.
 */
async function keepForResume(
  resumable: LegacyFileSystem.DownloadResumable,
  modelId: string,
  file: File,
): Promise<void> {
  try {
    await resumable.pauseAsync();
  } catch {
    // a failed task cannot always pause; savable() may still hold data
  }
  const data = resumable.savable().resumeData;
  if (data && file.exists) {
    try {
      await AsyncStorage.setItem(resumeKey(modelId), data);
      return;
    } catch {
      // fall through to a clean slate
    }
  }
  if (file.exists) file.delete();
  await clearResumeData(modelId);
}

/**
 * Downloads one model file in an iOS background URLSession (expo-file-system),
 * so it survives backgrounding, then checks it before writing the manifest: the
 * size must equal `config.sizeBytes` and the file must start with `GGUF`.
 * A file that fails either check is deleted and the error says "damaged".
 */
export async function downloadBaseModel(
  config: BaseModelDownloadConfig,
  onProgress?: (info: DownloadProgressInfo) => void,
): Promise<BaseModelManifest> {
  const modelDir = getModelDir(config.modelId);
  if (!modelDir.exists) {
    await modelDir.create({ intermediates: true });
  }

  const modelFile = getModelFile(config.modelId);
  logger.info('[ModelManager] Starting download', { modelUrl: config.modelUrl });

  // A saved resume point only counts while its partial file is still there.
  let resumeData = modelFile.exists ? await readResumeData(config.modelId) : undefined;
  if (!resumeData) await clearResumeData(config.modelId);

  // Native sends an event per write; only whole-percent changes reach JS state.
  let lastWholePercent = -1;
  const onTick = (p: LegacyFileSystem.DownloadProgressData) => {
    if (p.totalBytesExpectedToWrite <= 0) return;
    const pct = (p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100;
    const whole = Math.floor(pct);
    if (whole === lastWholePercent) return;
    lastWholePercent = whole;
    onProgress?.({
      bytesWritten: p.totalBytesWritten,
      contentLength: p.totalBytesExpectedToWrite,
      progress: pct,
    });
  };

  for (;;) {
    const resumable = LegacyFileSystem.createDownloadResumable(
      config.modelUrl,
      modelFile.uri,
      { sessionType: LegacyFileSystem.FileSystemSessionType.BACKGROUND },
      onTick,
      resumeData,
    );
    activeDownload = resumable;
    activeDownloadModelId = config.modelId;
    let result: LegacyFileSystem.FileSystemDownloadResult | undefined;
    try {
      result = await (resumeData ? resumable.resumeAsync() : resumable.downloadAsync());
    } catch (error) {
      // Still the active download means nobody cancelled it: an interruption, so keep the partial.
      if (activeDownload === resumable) await keepForResume(resumable, config.modelId, modelFile);
      throw error;
    } finally {
      if (activeDownload === resumable) activeDownload = null;
    }
    if (!result) {
      // The task resolves undefined when it was cancelled.
      throw new Error('Download has been aborted');
    }
    logger.info('[ModelManager] Download finished', { status: result.status });
    // 206 is a resumed transfer finishing; the size and GGUF checks below are the integrity gate.
    if (result.status === 200 || result.status === 206) break;
    // The server refused (the error body is now in the file): never resume from it.
    if (modelFile.exists) modelFile.delete();
    await clearResumeData(config.modelId);
    if (!resumeData) throw new Error(`Download failed with HTTP status ${result.status}`);
    resumeData = undefined; // the resume was rejected: one fresh download
  }
  await clearResumeData(config.modelId);

  const info = await modelFile.info();
  const sizeBytes = info.size ?? 0;
  if (sizeBytes !== config.sizeBytes) {
    if (modelFile.exists) modelFile.delete();
    throw new Error(`Damaged download: size ${sizeBytes}, expected ${config.sizeBytes}`);
  }
  if (!(await hasGgufMagic(modelFile))) {
    if (modelFile.exists) modelFile.delete();
    throw new Error('Damaged download: the file is not a GGUF');
  }

  const manifest: BaseModelManifest = {
    modelId: config.modelId,
    version: '1.0.0',
    sizeBytes,
    quantization: 'Q4_K_M',
    downloadedAt: new Date().toISOString(),
    ready: true,
  };

  await writeManifest(manifest);
  return manifest;
}

// ---------------------------------------------------------------------------
// Load / release: UNLOCKED internals. Call only while holding the llama lock.
// ---------------------------------------------------------------------------

/** Releases the resident context, if any. Unlocked: the caller holds the lock. */
export async function _releaseModel(): Promise<void> {
  const context = llamaContext;
  llamaContext = null;
  currentModelState = null;
  if (context) await context.release();
}

function initParamsFor(uri: string) {
  return {
    model: uri,
    n_ctx: LOCAL_CONTEXT_TOKENS,
    n_gpu_layers: 999, // Offload all layers to Metal
    n_threads: 4, // A-series: 2P + 4E cores; 4 threads avoids stalling on slow E-cores
    // Wired (mlocked) pages count in full against iOS's per-app memory limit,
    // and Kev is ~3 GB. mmap lets iOS page weights in and out instead of killing
    // the app.
    use_mlock: false,
    use_mmap: true,
    // `decide()` evaluates the read part of its prompt in one batch, and Kev
    // reads every option's hidden state; give it the whole context as one batch.
    n_batch: LOCAL_CONTEXT_TOKENS,
    flash_attn_type: 'on' as const,
    // f16 KV. Kev is a hybrid with only a few full-attention layers, so the KV
    // cache is small at this n_ctx even in f16. `decide()` gets no prompt-state
    // reuse: a hybrid's recurrent state cannot be rolled back, so every Kev call
    // evaluates its whole prompt.
    cache_type_k: 'f16' as const,
    cache_type_v: 'f16' as const,
    // No `embedding` / `pooling_type`: llama.rn puts Kev in embedding mode
    // itself, from the decision type the model declares.
  };
}

/** Loads `modelId`, releasing whatever is resident first. Unlocked. */
async function loadModel(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<ModelState> {
  const modelFile = getModelFile(modelId);
  if (!modelFile.exists) {
    throw new Error(`Model ${modelId} not found on disk. Download it first.`);
  }

  // Never two contexts at once: the old one is gone before the new one loads.
  await _releaseModel();

  // llama.rn surfaces only a generic "Failed to load model" string from JS, but
  // llama.cpp prints the real reason to stderr. Buffer the most recent native
  // lines so a failure can dump them.
  const nativeLogBuffer: string[] = [];
  const nativeLogSub = addNativeLogListener((level, text) => {
    nativeLogBuffer.push(`[${level}] ${text}`);
    if (nativeLogBuffer.length > 200) nativeLogBuffer.shift();
  });
  try {
    await toggleNativeLog(true);
  } catch (logErr) {
    logger.warn('[ModelManager] toggleNativeLog(true) failed', { error: String(logErr) });
  }

  // Pre-load diagnostics: path, size and the first bytes tell a junk file
  // (HTML, LFS pointer) from a valid GGUF that fails for runtime reasons.
  const diskPath = `${RNFS.CachesDirectoryPath}/${MODELS_DIR_NAME}/${modelId}/model.gguf`;
  let fileSizeBytes = -1;
  let headAscii = 'unread';
  try {
    const info = await modelFile.info();
    fileSizeBytes = info.size ?? -1;
  } catch (infoErr) {
    logger.warn('[ModelManager] modelFile.info() failed', { error: String(infoErr) });
  }
  try {
    const headB64 = await RNFS.read(diskPath, 16, 0, 'base64');
    const headBytes = Uint8Array.from(atob(headB64), (c) => c.charCodeAt(0));
    headAscii = Array.from(headBytes)
      .map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.'))
      .join('');
  } catch (readErr) {
    logger.warn('[ModelManager] failed to read first bytes of model file', { error: String(readErr) });
  }
  logger.info('[ModelManager] Pre-initLlama diagnostics', { modelId, diskPath, fileSizeBytes, headAscii });

  try {
    await loadLlamaModelInfo(modelFile.uri);
  } catch (infoErr) {
    logger.error('[ModelManager] loadLlamaModelInfo failed: file is not a parseable GGUF', {
      error: String(infoErr),
    });
  }

  const initParams = initParamsFor(modelFile.uri);
  logger.info('[ModelManager] Calling initLlama with params', initParams);

  let context: LlamaContext;
  const loadStartedAt = Date.now();
  // Loading runs for seconds in native code; a JS reload under it hands native
  // callbacks a torn-down runtime.
  const releaseRestartHold = holdRestart('model-load');
  try {
    context = await initLlama(initParams, onProgress ? (p) => onProgress(p) : undefined);
  } catch (initErr) {
    const e = initErr as Error & { code?: string | number };
    logger.error('[ModelManager] initLlama threw', {
      message: e?.message,
      code: e?.code,
      fileSizeBytes,
      headAscii,
      initParams,
      nativeLogTail: nativeLogBuffer.slice(-50),
    });
    throw initErr;
  } finally {
    releaseRestartHold();
    nativeLogSub.remove();
    toggleNativeLog(false).catch(() => {});
  }

  if (context.model?.decision?.type !== 'kev') {
    const decision = context.model?.decision;
    await context.release().catch(() => {});
    throw new Error(
      `Model ${modelId} is not a Kev decision model (decision type: ${decision?.type ?? 'none'}${decision?.error ? `, ${decision.error}` : ''})`,
    );
  }

  llamaContext = context;
  recordModelLoad(Date.now() - loadStartedAt);

  currentModelState = {
    modelId,
    loaded: true,
    contextWindow: LOCAL_CONTEXT_TOKENS,
    memoryUsageMB: Math.round((context.model?.size ?? 0) / (1024 * 1024)),
    backend: context.gpu ? 'metal' : 'cpu',
    inferenceSpeed: 0,
  };
  logger.info(
    `[ModelManager] Model loaded: ${modelId} | backend: ${currentModelState.backend} | memory: ${currentModelState.memoryUsageMB}MB`,
  );
  return currentModelState;
}

/** Throws LocalModelsOffError unless processing is set to on-device. */
export function _assertOnDeviceMode(): void {
  if (useMeraProtocolStore.getState().processingMode !== ProcessingMode.OnDevice) {
    throw new LocalModelsOffError();
  }
}

/**
 * Makes `modelId` (Kev) the resident model. Unlocked: call only while holding
 * the llama lock. Refuses outside on-device mode, so nothing can pull ~3 GB into
 * memory for a Cloud user.
 */
export async function _ensureLoaded(
  modelId: string,
  onProgress?: (progress: number) => void,
): Promise<ModelState> {
  _assertOnDeviceMode();
  if (currentModelState?.modelId === modelId && llamaContext) return currentModelState;
  return loadModel(modelId, onProgress);
}

// ---------------------------------------------------------------------------
// Public lifecycle: each takes the llama lock exactly once.
// ---------------------------------------------------------------------------

/** What `initBaseModel` reports: the built-in model writes the text and loads nothing. */
export const NATIVE_ENGINE_STATE: ModelState = {
  modelId: 'native',
  loaded: true,
  contextWindow: LOCAL_CONTEXT_TOKENS,
  memoryUsageMB: 0,
  backend: 'native',
  inferenceSpeed: 0,
};

/**
 * Makes the text engine ready and reports `ready` in the UI modelState: the
 * built-in model loads nothing (it runs out of process), so this only prewarms
 * it. The queue and the chat loader start only on `ready`. Kev loads only inside
 * `decide`. The arguments are the old text-model load's and are ignored.
 */
export async function initBaseModel(
  _modelId?: string,
  _onProgress?: (progress: number) => void,
): Promise<ModelState> {
  return withLlamaLock(async () => {
    _assertOnDeviceMode();
    prewarmNative();
    useMeraProtocolStore.getState().setModelState('ready');
    return NATIVE_ENGINE_STATE;
  });
}

/**
 * Releases the resident context after a native crash. The next call reloads
 * whichever model it needs.
 */
export function resetContext(): Promise<void> {
  return withLlamaLock(() => _releaseModel());
}

/** Unloads whichever model is resident. */
export function disposeModel(): Promise<void> {
  return withLlamaLock(() => _releaseModel());
}

/** Returns the resident model's state, or null if none is loaded. */
export function getModelState(): ModelState | null {
  return currentModelState;
}

/** Deletes one model's files. Refuses while that model is loaded. */
export function deleteBaseModel(modelId: string): Promise<void> {
  return withLlamaLock(async () => {
    if (currentModelState?.modelId === modelId && llamaContext) {
      throw new Error('Cannot delete a model that is currently loaded. Dispose it first.');
    }
    const modelDir = getModelDir(modelId);
    if (modelDir.exists) await modelDir.delete();
  });
}

/**
 * Deletes one model's files, releasing it first when it is the resident one, in
 * ONE lock hold, so nothing can load it between the release and the delete. The
 * caller moves the engine or the mode off this model first, so nothing asks for
 * it again afterwards.
 */
export function deleteDownloadedModel(modelId: string): Promise<void> {
  return withLlamaLock(async () => {
    if (currentModelState?.modelId === modelId) await _releaseModel();
    const modelDir = getModelDir(modelId);
    if (modelDir.exists) await modelDir.delete();
  });
}

/** On a phone below the floor a half download can never be finished or deleted by hand. Call under the lock. */
async function dropPartialModels(): Promise<void> {
  if (phoneAllowed()) return;
  for (const { modelId } of MODEL_CATALOG) {
    try {
      const dir = getModelDir(modelId);
      if (!dir.exists || (await isModelDownloaded(modelId))) continue;
      await dir.delete();
      await clearResumeData(modelId);
    } catch (err) {
      logger.captureException(err, { tags: { component: 'ModelManager', method: 'dropPartialModels' } });
    }
  }
}

export function deletePartialModels(): Promise<void> {
  return withLlamaLock(dropPartialModels);
}

/**
 * The boot purge for a phone not on OnDevice: deletes every entry in `mera-models/`
 * that is not a catalogue model (retired ids and unknown leftovers). The current
 * model stays, so a reader who flips back to Private cloud keeps the 3 GB file and
 * the next switch to On this phone needs no download. Refuses while a model is loaded.
 */
export function purgeStaleModels(): Promise<void> {
  return withLlamaLock(async () => {
    if (llamaContext) {
      throw new Error('Cannot purge models while one is loaded. Dispose it first.');
    }
    const root = new Directory(Paths.cache, MODELS_DIR_NAME);
    if (!root.exists) return;
    const keep = new Set(MODEL_CATALOG.map((m) => m.modelId));
    for (const entry of root.list()) {
      if (!keep.has(entry.name)) await entry.delete();
    }
    await dropPartialModels();
  });
}

/** Cancels the active download if one is in progress. */
export function cancelActiveDownload(): void {
  const download = activeDownload;
  const modelId = activeDownloadModelId;
  activeDownload = null;
  download?.cancelAsync().catch(() => {});
  if (download && modelId) {
    // Cancel means start over next time: no partial, no resume data.
    const file = getModelFile(modelId);
    if (file.exists) file.delete();
    void clearResumeData(modelId);
  }
}

/**
 * Whether a model is downloaded and ready. With no argument, the runnable rule
 * (D37): whether On this phone can run, which is a new enough phone, Kev on disk
 * AND the built-in model available right now. Availability is asked fresh every time.
 */
export async function isModelDownloaded(modelId?: string): Promise<boolean> {
  if (modelId === undefined) {
    if (!phoneAllowed()) return false;
    if (!(await isModelDownloaded(RELEVANCE_MODEL.modelId))) return false;
    return (await builtInAvailability()).available;
  }
  const manifest = await readManifest(modelId);
  return manifest?.ready === true;
}

/** Bytes the model's file takes on disk, or null when it is not there. */
export async function modelFileBytes(modelId: string): Promise<number | null> {
  const file = getModelFile(modelId);
  if (!file.exists) return null;
  return (await file.info()).size ?? null;
}

// ---------------------------------------------------------------------------
// Internal accessors (used by inference.ts)
// ---------------------------------------------------------------------------

export function _getContext(): LlamaContext | null {
  return llamaContext;
}

export function _updateInferenceSpeed(tokPerSec: number): void {
  if (currentModelState) {
    currentModelState = { ...currentModelState, inferenceSpeed: tokPerSec };
  }
}
