// Builds the page-translation options for the in-app browser. Cloud mode (the default) sends page
// text to Private cloud through the client's translatePageCloud; device mode uses the phone's
// translator, which translates a page only when its language pack is installed, and otherwise
// tells the screen why, so it can say so once. Cloud never falls back to the phone.

import { Platform } from 'react-native';
import { canonicalizeLanguageCode, primarySubtag } from '@/lib/algorithms/language-codes';
import { isTransportFailure } from '@/lib/algorithms/transient-error';
import { PAGE_EMPTY, PAGE_FAILED, PAGE_STALLED } from '@/lib/browser/browser-faults';
import { reportBrowserFault } from '@/lib/browser/report-fault';
import { detectLanguage, langPackStatus } from '@/lib/lang-packs';
import { raceSignal } from '@/lib/llm/abort-race';
import { getTranslationBackgroundGeneration } from '@/lib/translation-queue';
import { isUnauthenticatedError } from '@/lib/utils/retry';
import { bumpPageEpoch, translatePageBatch } from '@/lib/translation-service';
import { getModels, mlkitAvailable, mlkitCodeOf, refreshModels, useLanguageModels, usesMlKit } from '@/lib/translation/language-models';
import type { TextRole, TranslationOptions } from 'mera-news-browser';

export type CloudFailReason = 'failed' | 'offline' | 'busy';

export type TranslatorNote =
  | { kind: 'packMissing'; source: string; target: string }
  | { kind: 'needsIos18' }
  | { kind: 'cannotTranslate'; source?: string }
  // ML Kit path: a missing model downloads by itself; these three tell the screen what to say.
  | { kind: 'gettingModel'; source: string; code: string }
  // `page` is set on a hybrid page whose waiting `other` nodes can go now (the models landed, or failed and the
  // cloud takes them): the screen retries them.
  | { kind: 'modelReady'; page?: number }
  | { kind: 'getFailed'; source: string; code: string }
  // Cloud mode: the page did not translate, said once per page.
  | { kind: 'cloudFailed'; reason: CloudFailReason }
  /** Where this page is translated: the chip shows it, not the stored setting. */
  | { kind: 'engine'; engine: 'cloud' | 'device'; page: number }
  /** The cloud was asked twice for this page's article text and gave none: only the phone translated it. A later
   *  `engine` note takes it back. Not `engine: 'device'`, which means that nothing was sent. */
  | { kind: 'phoneOnly'; page: number };

/** Cloud nodes per page: the walker sends visible nodes first, so a long page keeps its tail original. */
export const CLOUD_NODES_PER_PAGE = 400;
/** One cloud call's ceiling, from its own start: under the translate lane's 35 s first-token deadline. */
export const CLOUD_CALL_MS = 20_000;
/** A whole walker batch (several calls): the module must get its reply inside its 60 s window. */
export const CLOUD_REPLY_MS = 50_000;
/** A batch up to this many chars goes as one call. Measured on Qwen4: about 0.8 s plus 1.4 s per 1,000 chars,
 *  and the limiter starts each further call about 1 s later, so a split pays only past here (owner). */
export const CLOUD_SINGLE_CHARS = 2500;
/** A longer batch is cut into even calls of at most this many chars and items, run side by side. */
export const CLOUD_CALL_ITEMS = 20;
export const CLOUD_CALL_CHARS = 2000;
/** Cloud calls in flight per page, across its batches. Each call's timer starts when it gets a place, so a
 *  call queued behind others never times out waiting; the limiter's one grant a second spaces them. */
export const CLOUD_CALLS_AT_ONCE = 3;
const CLOUD_FAILS_PER_PAGE = 2;
/** The pause before article text the cloud lost is asked once more: a dropped connection needs a moment. */
export const SECOND_ASK_WAIT_MS = 2_000;
// Partial nulls stay silently original; past this many nodes sent, a page with more than a fifth
// null says so. Judged on nodes: one null in a page's first batch is not a failed page.
const NULL_SHARE_LIMIT = 0.2;
const NULL_SHARE_MIN_NODES = 60;

// One controller for the page being translated, across translators: a new page, a rebuilt
// translator (new target) and the browser closing each abort the one before.
let pageAbort = new AbortController();
let closePage = () => {}; // says to Sentry what the page's cloud calls came to
const nextPage = () => {
  closePage();
  closePage = () => {};
  pageAbort.abort();
  pageAbort = new AbortController();
  return pageAbort;
};

const cloudClient = (): typeof import('@/lib/llm/translate-page') => require('@/lib/llm/translate-page');

/** An article in another language is on screen: fetch and verify the translate model's key now, so the
 *  page the reader may open next skips that hop. Cached for 30 min and shared with a fetch in flight, so a
 *  repeat costs nothing. Any failure is left for the page's own call to meet. */
export function warmPageTranslation(): void {
  const { usesGateway } = require('@/lib/llm/cloudComplete') as typeof import('@/lib/llm/cloudComplete');
  if (!usesGateway()) return;
  const { routeLane } = require('@/lib/llm/router') as typeof import('@/lib/llm/router');
  const head = routeLane('translate')[0];
  if (!head) return;
  const { attestProfile } = require('@/lib/llm/provider-e2ee') as typeof import('@/lib/llm/provider-e2ee');
  attestProfile(head, 'interactive').catch(() => undefined);
}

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

// Sites send a phone to their mobile or AMP copy of the article: still the article.
const bare = (url: string) => {
  const u = new URL(url);
  return u.hostname.replace(/^(www|m|mobile|amp)\./, '') + u.pathname.replace(/(\/amp)?\/*$/, '');
};
const sameArticle = (a: string, b: string | undefined) => {
  if (!b) return false;
  try {
    return bare(a) === bare(b);
  } catch {
    return false;
  }
};

/** Languages the phone's detector takes for one another (Marathi came back as Hindi). There, and only there, the
 *  page's own declared language decides: a template that declares the wrong one says "en", which is in no group. */
const LOOK_ALIKE = [['hi', 'mr', 'ne'], ['id', 'ms'], ['bs', 'hr', 'sr'], ['da', 'no'], ['cs', 'sk']];
function pageLanguage(detected: string | null, declared: string | null | undefined): string | null {
  if (!detected || !declared) return detected ?? declared ?? null;
  const [a, b] = [detected, declared].map((c) => primarySubtag(canonicalizeLanguageCode(c) ?? c));
  return LOOK_ALIKE.some((g) => g.includes(a) && g.includes(b)) ? declared : detected;
}

// ML Kit only knows bare tags ('zh', not 'zh-Hans'); iOS keeps the script to tell the Chinese scripts apart.
export const nativeCode = (code: string) => (Platform.OS === 'android' ? primarySubtag(canonicalizeLanguageCode(code) ?? code) : code);

export function createPageTranslator(o: {
  target: string;
  enabled: boolean;
  /** False while the reader has the original on screen: no second ask goes out then. */
  isOn?: () => boolean;
  /** Decides the engine: ML Kit everywhere except Traditional Chinese on iOS. */
  appLanguage: string;
  articleUrl?: string;
  /** The article's language; trusted only on the article's own URL. */
  sourceHint?: string | null;
  onNote: (n: TranslatorNote) => void;
  /** The effective mode ('hybrid' only while cloud is allowed). Default 'device'. */
  mode?: 'device' | 'hybrid';
}): TranslationOptions & { onCached(): void } {
  let epoch = 0;
  const mlkit = usesMlKit(o.appLanguage) && mlkitAvailable();
  let pageNo = 0;
  // ml: how this hybrid page uses ML Kit. ready: the phone translates every node now; downloading: the phone
  // translates the moment the models land (landed); none: no ML Kit for the pair, everything goes to the cloud as final.
  // sent: the cloud's answer for each body text already sent, so refine never sends it twice.
  // asks: how often each text went to the cloud, two at most; a text with no entry was never sent (cap, breaker).
  // drafted: the phone translated something; landed text of the cloud sets cloudText.
  const freshPage = () => {
    let land!: () => void;
    const landed = new Promise<void>((r) => (land = r));
    const p = {
      id: ++pageNo, abort: nextPage(), hybrid: false, ml: 'none' as 'ready' | 'downloading' | 'none',
      nodes: 0, back: 0, nulls: 0, fails: 0, said: false, landed, land, sent: new Map<string, Promise<string | null>>(),
      asks: new Map<string, 1 | 2>(), drafted: false, cloudText: false, phoneOnly: false,
      calls: 0, waiting: [] as (() => void)[],
      // For the report at the page's end. worked: batches with an answer; answered and empty: texts in calls that were
      // answered; ordinary: a failure that is no fault (offline, busy, slow, the app away); cloudMs: time in the cloud,
      // never how long the page was open.
      worked: 0, answered: 0, empty: 0, ordinary: false, cloudMs: 0,
    };
    closePage = () => {
      const extra = { stage: 'cloud', engine: 'cloud', phone: p.ml, ms: p.cloudMs, cloudNodes: p.nodes, cloudFails: p.fails };
      if (p.fails && !p.worked) {
        if (!p.ordinary) reportBrowserFault(PAGE_FAILED, extra);
      } else if (p.answered >= NULL_SHARE_MIN_NODES && p.empty / p.answered > NULL_SHARE_LIMIT) {
        reportBrowserFault(PAGE_EMPTY, { ...extra, emptyPercent: Math.round((100 * p.empty) / p.answered) });
      }
    };
    return p;
  };
  let page = freshPage();

  const fail = (p: typeof page, reason: CloudFailReason) => {
    if (p !== page || p.said) return;
    p.said = true;
    o.onNote({ kind: 'cloudFailed', reason });
  };

  // The chip's icon: the phone when only the phone translated this page, the cloud again once cloud text shows.
  const cloudLanded = (p: typeof page) => {
    p.cloudText = true;
    if (!p.phoneOnly) return;
    p.phoneOnly = false;
    o.onNote({ kind: 'engine', engine: 'cloud', page: p.id });
  };
  const cloudGaveNothing = (p: typeof page) => {
    if (p !== page || p.abort.signal.aborted || !p.drafted || p.cloudText || p.phoneOnly) return;
    p.phoneOnly = true;
    o.onNote({ kind: 'phoneOnly', page: p.id });
  };
  // A text the cloud lost goes out once more, unless the page has given up on the cloud.
  const mayAskAgain = (p: typeof page, t: string) => p.asks.get(t) === 1 && p.fails < CLOUD_FAILS_PER_PAGE;

  // The phone's pass over a whole walker batch, in both modes: translatePageBatch answers null past one call's
  // 40 items and 4000 chars, and a long article batch is far bigger, so it goes in calls that fit, in turn (one
  // native slot). hybrid: a throw is a lost call (nulls, the cloud takes over); device: it reaches the module.
  async function phonePass(texts: string[], source: string, target: string, viaMlkit: boolean, hybrid: boolean): Promise<(string | null)[]> {
    const out: (string | null)[] = [];
    for (const part of chunksFor(texts, 40, 4000)) {
      const call = translatePageBatch(part, source, target, { epoch, mlkit: viaMlkit });
      out.push(...(await (hybrid ? call.catch(() => part.map(() => null)) : call)));
    }
    return out;
  }

  // A place for one cloud call on page p, first come first served (the top of the page asks first). Resolves
  // with its release; a page or batch ending while it waits resolves with a no-op and the caller sends nothing.
  function place(p: typeof page, cap: AbortSignal): Promise<() => void> {
    const release = () => {
      const next = p.waiting.shift();
      if (next) next();
      else p.calls -= 1;
    };
    if (p.calls < CLOUD_CALLS_AT_ONCE) {
      p.calls += 1;
      return Promise.resolve(release);
    }
    return new Promise((resolve) => {
      const done = () => {
        p.abort.signal.removeEventListener('abort', quit);
        cap.removeEventListener('abort', quit);
      };
      const give = () => {
        done();
        resolve(release);
      };
      const quit = () => {
        const i = p.waiting.indexOf(give);
        if (i >= 0) p.waiting.splice(i, 1);
        done();
        resolve(() => undefined);
      };
      p.waiting.push(give);
      p.abort.signal.addEventListener('abort', quit);
      cap.addEventListener('abort', quit);
    });
  }

  // silent: a draft is on screen, so a failure or a null keeps it and says nothing.
  // secondMs: this is the second ask, with this long to answer. It adds nothing to the page's counts (cap, breaker,
  // report), which are about first asks: its texts are already in them. An open breaker stops it too.
  async function cloudBatch(texts: string[], source: string, target: string, silent = false, secondMs?: number): Promise<(string | null)[]> {
    const p = page;
    const none = () => texts.map(() => null);
    const second = secondMs !== undefined;
    const room = second ? texts.length : CLOUD_NODES_PER_PAGE - p.nodes;
    if (p.fails >= CLOUD_FAILS_PER_PAGE || room <= 0 || p.abort.signal.aborted) return none();
    const take = texts.slice(0, room);
    if (!second) p.nodes += take.length;
    for (const t of new Set(take)) p.asks.set(t, second || p.asks.has(t) ? 2 : 1);
    // Up to CLOUD_CALLS_AT_ONCE calls per page run side by side, each with its own deadline from the moment
    // it gets its place. The page's controller ends them all; the batch cap answers what is done.
    const cap = new AbortController();
    const capTimer = setTimeout(() => cap.abort(), secondMs ?? CLOUD_REPLY_MS);
    let timedOut = false;
    const started = Date.now();
    const away = getTranslationBackgroundGeneration();
    try {
      const c = cloudClient();
      const total = take.reduce((n, t) => n + t.length, 0);
      // Even pieces: the batch waits for its slowest call.
      const pieceChars = Math.ceil(total / Math.ceil(total / CLOUD_CALL_CHARS));
      const parts =
        total <= CLOUD_SINGLE_CHARS
          ? chunksFor(take, c.TRANSLATE_MAX_ITEMS, c.TRANSLATE_MAX_CHARS)
          : chunksFor(take, Math.min(CLOUD_CALL_ITEMS, c.TRANSLATE_MAX_ITEMS), Math.min(pieceChars, c.TRANSLATE_MAX_CHARS));
      const answers = await Promise.all(
        parts.map(async (part): Promise<{ out: (string | null)[]; ok: boolean; err?: unknown }> => {
          const lostPart = { out: part.map(() => null), ok: false };
          const release = await place(p, cap.signal);
          try {
            if (p.abort.signal.aborted || cap.signal.aborted) return lostPart;
            const ctl = new AbortController();
            const stop = () => ctl.abort();
            p.abort.signal.addEventListener('abort', stop);
            cap.signal.addEventListener('abort', stop);
            const timer = setTimeout(() => {
              timedOut = true;
              ctl.abort();
            }, CLOUD_CALL_MS);
            try {
              // Raced: attestation and the sign-in token take no signal, and a call stuck there never ended.
              return { out: await raceSignal(c.translatePageCloud(part, source, target, { signal: ctl.signal }), ctl.signal), ok: true };
            } catch (err) {
              return { ...lostPart, err }; // a lost part stays original
            } finally {
              clearTimeout(timer);
              p.abort.signal.removeEventListener('abort', stop);
              cap.signal.removeEventListener('abort', stop);
            }
          } finally {
            release();
          }
        }),
      );
      const got = answers.flatMap((a) => a.out);
      const ok = answers.filter((a) => a.ok).length;
      const lost = answers.find((a) => a.err !== undefined)?.err ?? null;
      if (p.abort.signal.aborted) return none();
      // Every call lost, and not to the batch cap: the module shows its error. Past the cap it gets what is done.
      if (!ok && lost && !cap.signal.aborted) throw lost;
      if (ok) p.worked += 1;
      else p.ordinary = true; // out of time, not refused
      if (got.some((x) => x !== null)) cloudLanded(p);
      if (second) return got;
      for (const a of answers) if (a.ok) {
        p.answered += a.out.length;
        p.empty += a.out.filter((x) => x === null).length;
      }
      p.back += got.length;
      p.nulls += got.filter((x) => x === null).length;
      if (!silent && p.back >= NULL_SHARE_MIN_NODES && p.nulls / p.back > NULL_SHARE_LIMIT) fail(p, 'failed');
      return texts.map((_, i) => got[i] ?? null);
    } catch (err) {
      if (p.abort.signal.aborted) return none(); // the page moved on or the browser closed: nothing to say
      if (!second) {
        p.back += take.length;
        p.nulls += take.length;
        p.fails += 1;
      }
      const reason = (err as { reason?: unknown } | null)?.reason;
      const cause = (err as { cause?: unknown } | null)?.cause ?? err;
      // As in the logger: a request that got no answer and a dead session have their own reports.
      const known = isTransportFailure(cause) || isUnauthenticatedError(cause) || (cause as { name?: unknown } | null)?.name === 'NoCredentialError';
      if (reason === 'offline' || reason === 'busy' || timedOut || known || away !== getTranslationBackgroundGeneration()) p.ordinary = true;
      // Our own deadline reads as busy: the service is up but slow.
      if (!silent) fail(p, reason === 'offline' || reason === 'busy' ? reason : timedOut ? 'busy' : 'failed');
      throw err; // the module shows its error state
    } finally {
      clearTimeout(capTimer);
      p.cloudMs += Date.now() - started;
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
      const raw = (sameArticle(info.url, o.articleUrl) ? o.sourceHint : null) ?? pageLanguage(await detectLanguage(info.sample), info.declaredLanguage);
      const source = raw ? (canonicalizeLanguageCode(raw) ?? raw) : null;
      if (!source) {
        o.onNote({ kind: 'cannotTranslate' });
        return null;
      }
      // The module skips a page already in the target itself; it needs the source back to show the chip.
      if (primarySubtag(source) === primarySubtag(o.target)) return source;
      // Cloud: any pair, no model on the phone. The privacy choice is read here, per page.
      const hybrid = o.mode === 'hybrid' && (await (require('@/lib/llm/on-device-gate') as typeof import('@/lib/llm/on-device-gate')).cloudAllowed());
      if (hybrid) {
        p.hybrid = true;
        const from = mlkit ? mlkitCodeOf(source) : null, to = mlkit ? mlkitCodeOf(o.target) : null;
        if (from && to) {
          await refreshModels();
          if ([from, to, 'en'].every((c) => useLanguageModels.getState().states[c] === 'onPhone')) p.ml = 'ready';
          else {
            // The page does not wait: its body text goes to the cloud now, the rest when the models land.
            p.ml = 'downloading';
            // A failed download sends the waiting text to the cloud (owner: ML Kit failing falls back to the cloud).
            const settle = (ok: boolean) => {
              if (p !== page) return;
              p.ml = ok ? 'ready' : 'none';
              p.land();
              o.onNote({ kind: 'modelReady', page: p.id });
            };
            void getModels([from, to]).then((ok) => settle(ok === true), () => settle(false));
          }
        }
        o.onNote({ kind: 'engine', engine: 'cloud', page: p.id });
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
        o.onNote({ kind: 'engine', engine: 'device', page: p.id });
        return source;
      }
      const status = await langPackStatus(nativeCode(source), nativeCode(o.target));
      if (status === 'installed') {
        o.onNote({ kind: 'engine', engine: 'device', page: p.id });
        return source;
      }
      if (status === 'downloadable') o.onNote({ kind: 'packMissing', source, target: o.target });
      else o.onNote(Platform.OS === 'ios' && Number(Platform.Version) < 18 ? { kind: 'needsIos18' } : { kind: 'cannotTranslate', source });
      return null;
    },
    cacheTag: o.mode ?? 'device',
    onCached: () => {
      if (page.hybrid) cloudLanded(page);
    },
    onStalled: ({ stage, ms, batches, refines, shown, drafts }) =>
      reportBrowserFault(PAGE_STALLED, { stage, engine: page.hybrid ? 'cloud' : 'device', phone: page.ml, ms, batches, refines, shown, drafts, cloudNodes: page.nodes, cloudFails: page.fails }),
    async translate(texts, source, target, roles: TextRole[]) {
      const p = page;
      if (!p.hybrid) return phonePass(texts, source, target, mlkit, false);
      const all = texts.map((_, i) => i);
      const viaCloud = async (idx: number[]) => {
        const got = idx.length ? await cloudBatch(idx.map((i) => texts[i]), source, target) : [];
        const out: (string | null)[] = texts.map(() => null);
        idx.forEach((i, k) => (out[i] = got[k]));
        return out;
      };
      // Article text the cloud lost and the phone has no words for: the original, as a draft, so refine asks again.
      const again = (i: number) => {
        if ((roles?.[i] !== 'article' && roles?.[i] !== 'headline') || !mayAskAgain(p, texts[i])) return null;
        p.sent.set(texts[i], Promise.resolve(null));
        return { draft: texts[i] };
      };
      if (p.ml === 'none') return (await viaCloud(all)).map((x, i) => x ?? again(i));

      // Body text goes to the cloud at once; the phone translates every node in parallel and neither waits
      // for the other. Cloud text always wins: landed first, it is final; landed later, refine swaps it in.
      const body = all.filter((i) => roles[i] !== 'other');
      const cloudAt = new Map<number, string | null>();
      let cloudErr: unknown = null;
      // Silent while the phone can draft: a failure keeps its text. Downloading, the cloud may be all there is.
      const cloud = (body.length ? cloudBatch(body.map((i) => texts[i]), source, target, p.ml === 'ready') : Promise.resolve([]))
        .then((got) => body.forEach((i, k) => cloudAt.set(i, got[k] ?? null)))
        .catch((err) => {
          cloudErr = err;
          body.forEach((i) => cloudAt.set(i, null));
        });
      body.forEach((i) => p.sent.set(texts[i], cloud.then(() => cloudAt.get(i) ?? null)));

      if (p.ml === 'downloading') {
        await Promise.race([cloud, p.landed]);
        if (p !== page) return texts.map(() => null);
        // p.ml moves when the download settles, after the narrowing above.
        if ((p.ml as string) !== 'ready') {
          // The cloud came first (or the download failed): body text final, the rest waits for retryUntranslated.
          await cloud;
          if (cloudErr) throw cloudErr;
          return texts.map((_, i) => (roles[i] === 'other' ? null : cloudAt.get(i) ?? again(i)));
        }
      }

      const ml = await phonePass(texts, source, target, true, true);
      if (p !== page) return texts.map(() => null);
      if (ml.every((x) => x === null)) {
        // A throw or the pair's breaker: the cloud takes every node as final (the body is already on its way).
        const rest = await viaCloud(all.filter((i) => roles[i] === 'other'));
        await cloud;
        const out = texts.map((_, i) => (roles[i] === 'other' ? rest[i] : cloudAt.get(i) ?? again(i)));
        // Nothing from either and nothing left to ask: the module shows its error, not a finished page.
        if (p === page && out.every((x) => x === null) && (cloudErr || p.fails >= CLOUD_FAILS_PER_PAGE)) throw cloudErr ?? new Error('page translation gave nothing');
        return out;
      }
      p.drafted = true;
      return texts.map((t, i) => {
        const m = ml[i];
        if (roles[i] === 'other') return m; // final; a single node the phone missed stays original
        const c = cloudAt.get(i);
        if (typeof c === 'string') return c; // the cloud landed first: its text is final
        if (c === null && !mayAskAgain(p, t)) return m; // never sent, asked twice or given up on: nothing more to wait for
        // The cloud is still out, or lost this text: the phone's now (the original where it missed), refine
        // brings the cloud's.
        return { draft: m ?? t };
      });
    },
    async refine(texts, source, target) {
      const p = page;
      const until = Date.now() + CLOUD_REPLY_MS;
      // Body text the first pass already sent is not sent again: its answer is awaited.
      const fresh = texts.filter((t) => !p.sent.has(t));
      let got: (string | null)[] = [];
      try {
        got = fresh.length ? await cloudBatch(fresh, source, target, true) : [];
      } catch {
        got = fresh.map(() => null);
      }
      const byText = new Map(fresh.map((t, k) => [t, got[k] ?? null]));
      const first = await Promise.all(texts.map((t) => (byText.has(t) ? byText.get(t)! : p.sent.get(t)!)));
      // Text the first pass sent and the cloud lost is asked once more, never a third time. The module gives a
      // refine up soon after CLOUD_REPLY_MS, so both asks share that time.
      const lost = texts.filter((t, i) => first[i] === null && !byText.has(t) && mayAskAgain(p, t));
      if (!lost.length || until - Date.now() <= SECOND_ASK_WAIT_MS) {
        if (first.some((x) => x === null)) cloudGaveNothing(p);
        return first;
      }
      const goOn = () => p === page && (o.isOn?.() ?? true);
      const second = new Promise((r) => setTimeout(r, SECOND_ASK_WAIT_MS))
        .then(() => (goOn() ? cloudBatch(lost, source, target, p.drafted || p.cloudText, until - Date.now()) : []))
        .catch((): null[] => []);
      lost.forEach((t, k) => p.sent.set(t, second.then((g) => g[k] ?? null)));
      const out = await Promise.all(texts.map((t, i) => first[i] ?? (byText.has(t) ? null : p.sent.get(t)!)));
      if (goOn()) cloudGaveNothing(p);
      return out;
    },
  };
}

/** Supersede anything still queued, and end every cloud batch, when the browser closes. */
export const endPageTranslation = (): void => {
  bumpPageEpoch();
  nextPage();
};
