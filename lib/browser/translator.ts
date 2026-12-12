// Builds the page-translation options for the in-app browser. Cloud mode (the default) sends page
// text to Private cloud through the client's translatePageCloud; device mode uses the phone's
// translator, which translates a page only when its language pack is installed, and otherwise
// tells the screen why, so it can say so once. Cloud never falls back to the phone.

import { Platform } from 'react-native';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { detectLanguage, langPackStatus } from '@/lib/lang-packs';
import { bumpPageEpoch, translatePageBatch } from '@/lib/translation-service';
import { getModels, mlkitAvailable, mlkitCodeOf, refreshModels, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import type { TranslationOptions } from 'mera-news-browser';

export type CloudFailReason = 'failed' | 'offline' | 'busy';

export type TranslatorNote =
  | { kind: 'packMissing'; source: string; target: string }
  | { kind: 'needsIos18' }
  | { kind: 'cannotTranslate'; source?: string }
  // ML Kit path: a missing model downloads by itself; these three tell the screen what to say.
  | { kind: 'gettingModel'; source: string; code: string }
  | { kind: 'modelReady' }
  | { kind: 'getFailed'; source: string; code: string }
  // Cloud mode: the page did not translate, said once per page.
  | { kind: 'cloudFailed'; reason: CloudFailReason }
  /** Where this page is translated: the chip shows it, not the stored setting. */
  | { kind: 'engine'; engine: 'cloud' | 'device' };

/** Cloud nodes per page: the walker sends visible nodes first, so a long page keeps its tail original. */
export const CLOUD_NODES_PER_PAGE = 400;
/** One cloud call's ceiling, from its own start: under the translate lane's 35 s first-token deadline. */
export const CLOUD_CALL_MS = 20_000;
/** A whole walker batch (several calls in turn): the module must get its reply inside its 60 s window. */
export const CLOUD_REPLY_MS = 50_000;
const CLOUD_FAILS_PER_PAGE = 2;
// Partial nulls stay silently original; past this many nodes sent, a page with more than a fifth
// null says so. Judged on nodes: one null in a page's first batch is not a failed page.
const NULL_SHARE_LIMIT = 0.2;
const NULL_SHARE_MIN_NODES = 60;

// One controller for the page being translated, across translators: a new page, a rebuilt
// translator (new target) and the browser closing each abort the one before.
let pageAbort = new AbortController();
const nextPage = () => {
  pageAbort.abort();
  pageAbort = new AbortController();
  return pageAbort;
};

const cloudClient = (): typeof import('@/lib/llm/translate-page') => require('@/lib/llm/translate-page');

// The walker's batch (40 nodes up to 2000 chars each) can be far over one cloud call's 4000 chars:
// it goes as several calls, each within the client's caps.
function chunksFor(texts: string[], maxItems: number, maxChars: number): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], chars = 0;
  for (const t of texts) {
    if (cur.length && (cur.length >= maxItems || chars + t.length > maxChars)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(t);
    chars += t.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

const sameUrl = (a: string, b: string | undefined) => {
  if (!b) return false;
  try {
    const x = new URL(a), y = new URL(b);
    return x.origin + x.pathname === y.origin + y.pathname;
  } catch {
    return false;
  }
};

// ML Kit only knows bare tags ('zh', not 'zh-Hans'); iOS keeps the script to tell the Chinese scripts apart.
export const nativeCode = (code: string) => (Platform.OS === 'android' ? primarySubtag(canonicalizeLanguageCode(code) ?? code) : code);

export function createPageTranslator(o: {
  target: string;
  enabled: boolean;
  /** Decides the engine: ML Kit everywhere except Traditional Chinese on iOS. */
  appLanguage: string;
  articleUrl?: string;
  /** The article's language; trusted only on the article's own URL. */
  sourceHint?: string | null;
  onNote: (n: TranslatorNote) => void;
  /** 'cloud' applies only while cloud is allowed (not "On this phone" processing). Default 'device'. */
  mode?: 'device' | 'cloud';
}): TranslationOptions {
  let epoch = 0;
  const mlkit = usesMlKit(o.appLanguage) && mlkitAvailable();
  const freshPage = () => ({ abort: nextPage(), cloud: false, nodes: 0, back: 0, nulls: 0, fails: 0, said: false });
  let page = freshPage();

  const fail = (p: typeof page, reason: CloudFailReason) => {
    if (p !== page || p.said) return;
    p.said = true;
    o.onNote({ kind: 'cloudFailed', reason });
  };

  async function cloudBatch(texts: string[], source: string, target: string): Promise<(string | null)[]> {
    const p = page;
    const none = () => texts.map(() => null);
    const room = CLOUD_NODES_PER_PAGE - p.nodes;
    if (p.fails >= CLOUD_FAILS_PER_PAGE || room <= 0 || p.abort.signal.aborted) return none();
    const take = texts.slice(0, room);
    p.nodes += take.length;
    // The limiter grants about one call a second, so the calls go in turn (the top of the page lands
    // first), each with its own deadline from its own start. The page's controller ends them all.
    const cap = new AbortController();
    const capTimer = setTimeout(() => cap.abort(), CLOUD_REPLY_MS);
    let timedOut = false;
    try {
      const c = cloudClient();
      const got: (string | null)[] = [];
      let ok = 0, lost: unknown = null;
      for (const part of chunksFor(take, c.TRANSLATE_MAX_ITEMS, c.TRANSLATE_MAX_CHARS)) {
        if (p.abort.signal.aborted || cap.signal.aborted) {
          got.push(...part.map(() => null));
          continue;
        }
        const ctl = new AbortController();
        const stop = () => ctl.abort();
        p.abort.signal.addEventListener('abort', stop);
        cap.signal.addEventListener('abort', stop);
        const timer = setTimeout(() => {
          timedOut = true;
          ctl.abort();
        }, CLOUD_CALL_MS);
        try {
          got.push(...(await c.translatePageCloud(part, source, target, { signal: ctl.signal })));
          ok += 1;
        } catch (err) {
          lost ??= err;
          got.push(...part.map(() => null)); // a lost part stays original
        } finally {
          clearTimeout(timer);
          p.abort.signal.removeEventListener('abort', stop);
          cap.signal.removeEventListener('abort', stop);
        }
      }
      if (p.abort.signal.aborted) return none();
      // Every call lost, and not to the batch cap: the module shows its error. Past the cap it gets what is done.
      if (!ok && lost && !cap.signal.aborted) throw lost;
      p.back += got.length;
      p.nulls += got.filter((x) => x === null).length;
      if (p.back >= NULL_SHARE_MIN_NODES && p.nulls / p.back > NULL_SHARE_LIMIT) fail(p, 'failed');
      return texts.map((_, i) => got[i] ?? null);
    } catch (err) {
      if (p.abort.signal.aborted) return none(); // the page moved on or the browser closed: nothing to say
      p.back += take.length;
      p.nulls += take.length;
      p.fails += 1;
      const reason = (err as { reason?: unknown } | null)?.reason;
      // Our own deadline reads as busy: the service is up but slow.
      fail(p, reason === 'offline' || reason === 'busy' ? reason : timedOut ? 'busy' : 'failed');
      throw err; // the module shows its error state
    } finally {
      clearTimeout(capTimer);
    }
  }

  return {
    target: o.target,
    enabled: o.enabled,
    async resolveSource(info) {
      epoch = bumpPageEpoch(); // a new page supersedes every batch still waiting
      page = freshPage();
      const p = page;
      // The page's text before its declared lang: site templates often declare "en" over other languages.
      const raw = (sameUrl(info.url, o.articleUrl) ? o.sourceHint : null) ?? (await detectLanguage(info.sample)) ?? info.declaredLanguage;
      const source = raw ? (canonicalizeLanguageCode(raw) ?? raw) : null;
      if (!source) {
        o.onNote({ kind: 'cannotTranslate' });
        return null;
      }
      // The module skips a page already in the target itself; it needs the source back to show the chip.
      if (primarySubtag(source) === primarySubtag(o.target)) return source;
      // Cloud: any pair, no model on the phone. The privacy choice is read here, per page.
      if (o.mode === 'cloud' && (await (require('@/lib/llm/on-device-gate') as typeof import('@/lib/llm/on-device-gate')).cloudAllowed())) {
        p.cloud = true;
        o.onNote({ kind: 'engine', engine: 'cloud' });
        return source;
      }
      if (mlkit) {
        const from = mlkitCodeOf(source), to = mlkitCodeOf(o.target);
        if (!from || !to) {
          o.onNote({ kind: 'cannotTranslate', source });
          return null;
        }
        await refreshModels();
        const have = () => useLanguageModels.getState().states;
        const first = [from, to, 'en'].find((c) => have()[c] !== 'onPhone');
        if (first) {
          // No prompt and no Get: the model downloads, then the page translates.
          o.onNote({ kind: 'gettingModel', source, code: first });
          if (!(await getModels([from, to]))) {
            o.onNote({ kind: 'getFailed', source, code: [from, to, 'en'].find((c) => have()[c] !== 'onPhone') ?? first });
            return null;
          }
          o.onNote({ kind: 'modelReady' });
        }
        o.onNote({ kind: 'engine', engine: 'device' });
        return source;
      }
      const status = await langPackStatus(nativeCode(source), nativeCode(o.target));
      if (status === 'installed') {
        o.onNote({ kind: 'engine', engine: 'device' });
        return source;
      }
      if (status === 'downloadable') o.onNote({ kind: 'packMissing', source, target: o.target });
      else o.onNote(Platform.OS === 'ios' && Number(Platform.Version) < 18 ? { kind: 'needsIos18' } : { kind: 'cannotTranslate', source });
      return null;
    },
    translate: (texts, source, target) => (page.cloud ? cloudBatch(texts, source, target) : translatePageBatch(texts, source, target, { epoch, mlkit })),
  };
}

/** Supersede anything still queued, and end every cloud batch, when the browser closes. */
export const endPageTranslation = (): void => {
  bumpPageEpoch();
  nextPage();
};
