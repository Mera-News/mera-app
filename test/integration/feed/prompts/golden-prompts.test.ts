// Golden test: the old-path shim (lib/mera-protocol/scoring-service) and the
// harness must build byte-identical score/reason BatchCalls. Nothing is mocked:
// the shim runs against the in-memory DB, whose facts are seeded through the
// fact service, and the real mera-protocol store (default CLOUD mode).
//
// "Byte-identical" now means identical MODULO the per-build article-fence
// nonce, which is random by design and therefore differs between any two
// independent builds. See `stripNonce` below, and the fence-shape assertions at
// the end of the file which pin what the normalisation deliberately hides.

import {
  buildRelevanceCalls as shimBuildRelevanceCalls,
  buildReasonCallsForSubset as shimBuildReasonCallsForSubset,
  resolveReasonCallId,
} from '@/lib/mera-protocol/scoring-service';
import {
  buildRelevanceCalls as harnessBuildRelevanceCalls,
  buildReasonCallsForSubset as harnessBuildReasonCallsForSubset,
  buildScoreCallForChunk,
  buildUserContext,
  EMPTY_FACT_BANK_CONTEXT,
  localDay,
  withAddedDate,
} from '@/lib/news-harness/article-pipeline/scoring';
import {
  CLOUD_RELEVANCE_SYSTEM_PROMPT,
  CLOUD_REASON_SYSTEM_PROMPT,
  CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT,
  CLOUD_HEADLINE_REASON_SYSTEM_PROMPT,
  CLOUD_V3_NOTE_SYSTEM_PROMPT,
  CLOUD_FEED_VERIFIER_SYSTEM_PROMPT,
  LOCAL_RELEVANCE_SYSTEM_PROMPT,
  LOCAL_REASON_SYSTEM_PROMPT,
  CLOUD_HEADLINE_REASON_SYSTEM_PROMPT_PRE_GEO,
  RULE_NAME_BAN,
} from '@/lib/news-harness/prompts/prompts';
import { estimateTokens } from '@/lib/algorithms/estimate-tokens';
// The REAL encrypt path, so the wire-size formula below is proved, not assumed.
// `e2ee-crypto` is the Node-importable half of the E2EE module on purpose.
import { ed25519 } from '@noble/curves/ed25519.js';
import { encryptContent, bytesToHex } from '@/lib/e2ee/e2ee-crypto';
import { addFact } from '@/lib/database/services/fact-service';
import { useFakeClock } from '@/test/helpers';
import type { ScoringCandidate } from '@/lib/news-harness/core/types';

const FACT_STATEMENTS = ['Lives in Amsterdam, Netherlands', 'Works in AI'];
// What the shim sends for the seeded bank: each fact with the day it was saved (beforeEach seeds
// them a second apart from T0, newest first) and today's date. The twin is given the same.
const T0 = Date.parse('2026-10-09T00:00:00Z');
const DATED_FACTS = FACT_STATEMENTS.map((st, j) => withAddedDate(st, T0 + (FACT_STATEMENTS.length - 1 - j) * 1000));
const todayNow = () => localDay(Date.now());

// Article content is fenced with a per-build random nonce, so two independent
// builds of the same prompt differ in exactly that token and nowhere else. The
// guarantee this file exists to pin is shim/harness STRUCTURAL identity, not
// equality of a random value, so both sides are normalised before comparison
// and the fence itself is asserted separately below.
//
// The shim (lib/mera-protocol/scoring-service) does not thread a nonce through,
// so pinning the value instead of normalising it is not available here.
const NONCE = /[a-f0-9]{12}/g;
const stripNonce = (s: string) => s.replace(NONCE, 'NONCE');
const stripNonces = (xs: string[]) => xs.map(stripNonce);

// The shim's reason call ids are POSITIONAL (`reason:0`, `reason:1`, ...): the id travels outside
// the E2EE envelope, so it must not carry an article id. The harness keeps `reason:<article id>`.
// Identity is compared after mapping each shim id back through the shim's own resolver.
type ShimReasonBuild = Awaited<ReturnType<typeof shimBuildReasonCallsForSubset>>;
const shimReasonIds = (shim: ShimReasonBuild) => {
  const order = shim.eligibleCandidates.map((c) => c.id);
  return shim.calls.map((c) => resolveReasonCallId(c.id, order));
};

function candidate(id: string): ScoringCandidate {
  return {
    id,
    titleEn: `Title ${id}`,
    descriptionEn: `Description for ${id}`,
    countryCode: 'NLD',
    userTopicIds: [],
    relatedFacts: [{ id: `f-${id}`, statement: `related fact ${id}` }],
  };
}

/**
 * A candidate carrying a PUBLISHER and a non-English language, which the plain
 * `candidate()` above does not.
 *
 * Its absence is how a real gap hid: the shim builds its own article block, and
 * when `publicationName` was threaded into the harness but not the shim, this
 * file still passed because BOTH sides omitted a line neither fixture asked
 * for. A parity test whose fixture lacks the field cannot detect divergence in
 * that field.
 *
 * It also pins the alpha-3 path on a second code. The stored codes are alpha-3
 * (`NLD`, `PRT`, `ESP`), and `resolveCountryName` resolves them via the alias
 * table, so "PRT" must reach the prompt as "Portugal" on BOTH sides. That
 * matters beyond parity: an article whose country line goes missing is scored
 * with no geographic signal at all.
 */
function publisherCandidate(id: string): ScoringCandidate {
  return {
    ...candidate(id),
    countryCode: 'PRT',
    publicationName: 'Diário de Notícias',
    languageCode: 'pt',
  };
}

// The shim reads its fact bank through getFacts(), newest first. Seed in
// reverse with the clock a second apart so the order is FACT_STATEMENTS'.
beforeEach(async () => {
  const t0 = T0;
  useFakeClock(t0);
  for (const [i, statement] of [...FACT_STATEMENTS].reverse().entries()) {
    jest.setSystemTime(t0 + i * 1000);
    await addFact(statement);
  }
  jest.useRealTimers();
});

describe('golden — buildRelevanceCalls', () => {
  it('shim and harness produce byte-identical score calls (incl. chunking)', async () => {
    const candidates = ['a', 'b', 'c', 'd', 'e', 'f'].map(candidate); // 6 → 2 chunks
    const shim = await shimBuildRelevanceCalls(candidates);
    const harness = harnessBuildRelevanceCalls(candidates, DATED_FACTS, undefined, undefined, undefined, todayNow());

    expect(shim.calls.map((c) => c.id)).toEqual(harness.calls.map((c) => c.id));
    expect(shim.calls.map((c) => c.system)).toEqual(harness.calls.map((c) => c.system));
    expect(stripNonces(shim.calls.map((c) => c.prompt))).toEqual(
      stripNonces(harness.calls.map((c) => c.prompt)),
    );
    expect(shim.calls.map((c) => c.temperature)).toEqual(
      harness.calls.map((c) => c.temperature),
    );
    expect(shim.calls.map((c) => c.maxTokens)).toEqual(
      harness.calls.map((c) => c.maxTokens),
    );
  });
});

describe('golden — buildReasonCallsForSubset', () => {
  it('shim and harness produce byte-identical reason calls', async () => {
    const candidates = [candidate('a'), candidate('b')];
    const relevanceMap = { a: 0.8, b: 0.92 };
    const shim = await shimBuildReasonCallsForSubset(candidates, relevanceMap, 0.3);
    const harness = harnessBuildReasonCallsForSubset(
      candidates,
      relevanceMap,
      0.3,
      DATED_FACTS,
      undefined, undefined, false, undefined, todayNow(),
    );

    expect(shim.calls.map((c) => c.id)).toEqual(['reason:0', 'reason:1']);
    expect(shimReasonIds(shim)).toEqual(harness.calls.map((c) => c.id));
    expect(shim.calls.map((c) => c.system)).toEqual(harness.calls.map((c) => c.system));
    expect(stripNonces(shim.calls.map((c) => c.prompt))).toEqual(
      stripNonces(harness.calls.map((c) => c.prompt)),
    );
  });
});

describe('harness buildScoreCallForChunk', () => {
  it('defaults the system prompt to CLOUD_RELEVANCE_SYSTEM_PROMPT', () => {
    const { system } = buildScoreCallForChunk([candidate('a')], FACT_STATEMENTS);
    expect(system).toBe(CLOUD_RELEVANCE_SYSTEM_PROMPT);
  });
});

describe('golden — measured prompt sizes', () => {
  // These four numbers are pinned so editing a prompt fails loudly. They once
  // fed a separate headline call size (5 x 4454/7105 -> 3); headlines now take
  // the ordinary 5 per call, so they only guard prompt growth.
  //
  // The first two ALSO guard the CLOUD_REASON_VOICE_RULE extraction (P4a): the
  // voice paragraph was lifted out of CLOUD_REASON_SYSTEM_PROMPT into a shared
  // const so the headline reason prompt cannot carry a retyped copy. Nothing
  // else pins that prompt's content — config.test.ts and the shim comparisons
  // above are all identity checks against the same const, so a whitespace slip
  // during the extraction would have passed every existing test.
  it('pins the estimated token size of each cloud scoring prompt', () => {
    // RE-PINNED when the article-scope rule was promoted into the shared base:
    // one section in ONE const, so every prompt built on it moved by the same
    // +130 tokens.
    //
    // RE-PINNED AGAIN when the headline reason prompt dropped the anchor table
    // to fit the gateway wire cap: 8256 -> 6958, a 1298-token cut that no other
    // prompt takes. See the wire-cap block below for why.
    //
    // RE-PINNED for the retention rubric (D11): domain test, whose-life-changes,
    // trip expiry, family bands, anchors; paid for in bytes by the Jersey worked
    // example and every spaced em dash in the base, so the headline relevance
    // prompt still fits the 90% wire cap below.
    // named tier (0.40 to 0.55, shown): relevance and reason grew; the shared base was
    // tightened to pay for it, so both headline prompts shrank and keep the 90% wire cap.
    expect(estimateTokens(CLOUD_RELEVANCE_SYSTEM_PROMPT)).toBe(4821);
    expect(estimateTokens(CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT)).toBe(7271);
    // ux1: +43 for RULE_NAME_BAN, which names the rubric label in every spelling.
    expect(estimateTokens(CLOUD_REASON_SYSTEM_PROMPT)).toBe(5825);
    expect(estimateTokens(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT)).toBe(7067);
  });

  // The four above were the only pinned prompts. These four were not pinned by
  // anything, and two of them are reachable from a single shared edit:
  //
  //   - CLOUD_V3_NOTE_SYSTEM_PROMPT and CLOUD_HEADLINE_REASON_SYSTEM_PROMPT both
  //     embed CLOUD_REASON_VOICE_RULE, so a one-line change to that shared const
  //     moves THREE prompts and only one of them used to notice.
  //   - CLOUD_V3_NOTE_SYSTEM_PROMPT is built ON CLOUD_FEED_VERIFIER_SYSTEM_PROMPT,
  //     so a verifier edit moves it transitively. Pinning the note alone would
  //     say it moved without saying why; pinning both separates the two causes.
  //   - The LOCAL pair is pinned because the on-device family is deliberately
  //     OUT OF SCOPE for prompt experiments and nothing exercises it —
  //     eval:golden scores relevance and never runs a reason prompt at all. An
  //     unmeasured path with no pin is one where a change ships invisibly.
  it('pins the estimated token size of the prompts nothing else guards', () => {
    expect(estimateTokens(CLOUD_V3_NOTE_SYSTEM_PROMPT)).toBe(1889);
    expect(estimateTokens(CLOUD_FEED_VERIFIER_SYSTEM_PROMPT)).toBe(1537);
    expect(estimateTokens(LOCAL_RELEVANCE_SYSTEM_PROMPT)).toBe(1119);
    expect(estimateTokens(LOCAL_REASON_SYSTEM_PROMPT)).toBe(1580);
  });

  // THE GATEWAY WIRE CAP. A PROD 400 lives behind these numbers.
  //
  // Every call in a bundle carries the same system string, so
  // `submitInferenceJob` hoists it into the job's `sharedSystem` and encrypts it
  // ONCE (`lib/services/scoring-pipeline.ts` is the caller, through
  // `sendInferenceRequest`). The gateway's DTO rejects that field over
  // MAX_SHARED_SYSTEM_BYTES = 65536. On 2026-09-17 prod returned
  //   400 "sharedSystem must be shorter than or equal to 65536 characters"
  // on a live scoring job, because CLOUD_HEADLINE_REASON_SYSTEM_PROMPT was
  // 66982 on the wire. It had been over the cap by 408 BEFORE the article-scope
  // rule was promoted, so reverting a prompt rule would not have fixed it: the
  // headline reason prompt now drops the anchor table, which is pass-1
  // calibration and dead weight in a pass that is handed its score.
  //
  // BYTES, NOT CHARACTERS. These prompts are full of em dashes and arrows, so
  // the utf8 length runs about 1.2% above `.length` — 400 bytes on the headline
  // prompts, which is the difference between passing and not.
  const CAP = 65536;
  const wire = (p: string) => 2 * (Buffer.byteLength(p, 'utf8') + 72);

  // Only prompts that are actually SENT. The `_V1` and `_PRE_GEO` composites
  // are archives of what shipped and must never be "fixed" to fit; see the
  // over-cap assertion below, which pins that they are over and arm-only.
  const SHIPPED_SYSTEM_PROMPTS: [string, string][] = [
    ['CLOUD_RELEVANCE_SYSTEM_PROMPT', CLOUD_RELEVANCE_SYSTEM_PROMPT],
    ['CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT', CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT],
    ['CLOUD_REASON_SYSTEM_PROMPT', CLOUD_REASON_SYSTEM_PROMPT],
    ['CLOUD_HEADLINE_REASON_SYSTEM_PROMPT', CLOUD_HEADLINE_REASON_SYSTEM_PROMPT],
    ['CLOUD_FEED_VERIFIER_SYSTEM_PROMPT', CLOUD_FEED_VERIFIER_SYSTEM_PROMPT],
    ['CLOUD_V3_NOTE_SYSTEM_PROMPT', CLOUD_V3_NOTE_SYSTEM_PROMPT],
    ['LOCAL_RELEVANCE_SYSTEM_PROMPT', LOCAL_RELEVANCE_SYSTEM_PROMPT],
    ['LOCAL_REASON_SYSTEM_PROMPT', LOCAL_REASON_SYSTEM_PROMPT],
  ];

  it('proves the wire formula against the REAL encryptContent, not a guess', () => {
    // 32 B ephemeral pubkey + 24 B nonce + ciphertext + 16 B poly1305 tag, hex.
    // Asserted rather than assumed, because every number below is computed from
    // this formula and a wrong constant would make the whole guard decorative.
    const sk = ed25519.utils.randomSecretKey();
    const ctx = {
      modelPubKeyHex: bytesToHex(ed25519.getPublicKey(sk)),
      privateKey: sk,
      clientPubKeyHex: '',
      algo: 'ed25519' as const,
      headers: {} as never,
    };
    for (const [, p] of SHIPPED_SYSTEM_PROMPTS) {
      expect(encryptContent(p, ctx).length).toBe(wire(p));
    }
  });

  it.each(SHIPPED_SYSTEM_PROMPTS)(
    '%s fits the gateway cap with at least 10%% to spare',
    (_name, prompt) => {
      // 0.9 * CAP, not CAP. A prompt sitting at 99% of the limit is one edit
      // from a prod 400, and the edit that breaks it is usually in the SHARED
      // base, so its author is not looking at this prompt at all.
      expect(wire(prompt)).toBeLessThanOrEqual(0.9 * CAP);
    },
  );

  it('pins the wire size of every shipped system prompt', () => {
    // The tripwire. A number moving here means a prompt grew; check it against
    // the cap above before re-pinning.
    expect(SHIPPED_SYSTEM_PROMPTS.map(([n, p]) => `${n} ${wire(p)}`)).toEqual([
      'CLOUD_RELEVANCE_SYSTEM_PROMPT 38858',
      'CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT 58598',
      'CLOUD_REASON_SYSTEM_PROMPT 46922',
      'CLOUD_HEADLINE_REASON_SYSTEM_PROMPT 56962',
      'CLOUD_FEED_VERIFIER_SYSTEM_PROMPT 12512',
      'CLOUD_V3_NOTE_SYSTEM_PROMPT 15342',
      'LOCAL_RELEVANCE_SYSTEM_PROMPT 9232',
      'LOCAL_REASON_SYSTEM_PROMPT 12964',
    ]);
  });

  it('records that the pre-geo headline reason ARCHIVE is over the cap', () => {
    // Deliberate, and the reason `pre-geo-control` must never be run on a
    // headline bundle: this string is the byte-exact record of what shipped,
    // and what shipped was already 408 over. Fixing it would destroy the
    // archive; the arm's description carries the warning. Since the retention
    // rubric (D20.6) the pre-geo arms are "current base minus the geo rule",
    // no longer byte-exact to what shipped, and still over the cap.
    expect(wire(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT_PRE_GEO)).toBe(65794);
    expect(wire(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT_PRE_GEO)).toBeGreaterThan(CAP);
  });

  it('keeps the headline reason prompt as the ONLY shipped one without anchors', () => {
    // The cut is surgical on purpose. Anything that CHOOSES a score keeps its
    // 47 calibration examples; only the pass that is handed one loses them.
    expect(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT).not.toContain('## Anchors (example user');
    for (const [name, p] of SHIPPED_SYSTEM_PROMPTS) {
      if (name === 'CLOUD_HEADLINE_REASON_SYSTEM_PROMPT') continue;
      if (!name.startsWith('CLOUD_') || name.includes('VERIFIER') || name.includes('V3_NOTE')) continue;
      expect(p).toContain('## Anchors (example user');
    }
    // What replaces it for pass 2: the score-to-tone table and the impact
    // block's own worked examples, both still present.
    expect(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT).toContain('### Worked examples');
    expect(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT).toContain('## Priority');
    expect(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT).toContain('## Article scope');
  });

  it('keeps the V3 note prompt built ON the verifier rather than restating it', () => {
    // The note prompt's own header says it "REUSES CLOUD_FEED_VERIFIER_SYSTEM_PROMPT
    // verbatim rather than restating its rules", because those NO-patterns were
    // validated against the golden 1000-article run and a second copy would
    // drift from them. This is that claim, asserted.
    expect(CLOUD_V3_NOTE_SYSTEM_PROMPT.startsWith(CLOUD_FEED_VERIFIER_SYSTEM_PROMPT)).toBe(
      true,
    );
    expect(estimateTokens(CLOUD_V3_NOTE_SYSTEM_PROMPT)).toBeGreaterThan(
      estimateTokens(CLOUD_FEED_VERIFIER_SYSTEM_PROMPT),
    );
  });

  it('keeps every LOCAL prompt smaller than its CLOUD counterpart', () => {
    // The on-device model loses calibration on a prompt the cloud model holds
    // fine, which is why the two families exist at all. A local prompt that grew
    // past its cloud twin has lost the only reason it is a separate string.
    expect(estimateTokens(LOCAL_RELEVANCE_SYSTEM_PROMPT)).toBeLessThan(
      estimateTokens(CLOUD_RELEVANCE_SYSTEM_PROMPT),
    );
    expect(estimateTokens(LOCAL_REASON_SYSTEM_PROMPT)).toBeLessThan(
      estimateTokens(CLOUD_REASON_SYSTEM_PROMPT),
    );
  });

  it('keeps the headline variants strictly additive over the live prompts', () => {
    // Same base + the same shared voice rule ⇒ the headline prompt is always
    // longer than its live counterpart. If this ever inverts, something was
    // REPLACED rather than added and the tier/voice guarantees are gone.
    expect(estimateTokens(CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT)).toBeGreaterThan(
      estimateTokens(CLOUD_RELEVANCE_SYSTEM_PROMPT),
    );
    expect(estimateTokens(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT)).toBeGreaterThan(
      estimateTokens(CLOUD_REASON_SYSTEM_PROMPT),
    );
  });
});

// ---------------------------------------------------------------------------
// P4b — the SHIM is the live path (lib/services/scoring-pipeline imports its
// builders from lib/mera-protocol/scoring-service, not from the harness). The
// blocks above only ever build standard candidates, so they would stay green
// with the headline routing wired in the harness and missing from the shim —
// exactly how this feature would ship inert. These pin shim/harness identity on
// the HEADLINE path too.
// ---------------------------------------------------------------------------

function headlineCandidate(id: string): ScoringCandidate {
  return {
    ...candidate(id),
    meta: {
      id,
      titleEn: `Title ${id}`,
      descriptionEn: `Description for ${id}`,
      publicationName: null,
      countryCode: null,
      firstPubDateMs: null,
      maxClusterSize: null,
      eventType: null,
      category: null,
      geoTagsJson: null,
      entitiesJson: null,
      matchedTopicsJson: null,
      headlineScope: 'GLOBAL',
      stableClusterId: null,
    },
  };
}

describe('golden — headline variant (P4b routing)', () => {
  it('shim and harness produce byte-identical HEADLINE score calls (one chunk size, 5)', async () => {
    const candidates = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(headlineCandidate);
    const shim = await shimBuildRelevanceCalls(candidates);
    const harness = harnessBuildRelevanceCalls(candidates, DATED_FACTS, undefined, undefined, undefined, todayNow());

    // 7 headline candidates at 5 per call = 2 calls: headlines take no size of their own.
    expect(shim.calls).toHaveLength(2);
    expect(shim.scoreChunkSize).toBe(5);
    expect(harness.scoreChunkSize).toBe(5);
    expect(shim.calls.map((c) => c.id)).toEqual(harness.calls.map((c) => c.id));
    expect(shim.calls.map((c) => c.system)).toEqual(harness.calls.map((c) => c.system));
    expect(stripNonces(shim.calls.map((c) => c.prompt))).toEqual(
      stripNonces(harness.calls.map((c) => c.prompt)),
    );
    expect(shim.calls.every((c) => c.system === CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT)).toBe(
      true,
    );
  });

  it('the SHIM routes headline candidates to the headline relevance prompt', async () => {
    const shim = await shimBuildRelevanceCalls([headlineCandidate('a')]);
    expect(shim.calls[0].system).toBe(CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT);
  });

  it('shim and harness pick the prompt PER CALL in a mixed bundle, identically', async () => {
    const candidates = [
      ...['s0', 's1', 's2', 's3', 's4'].map(candidate),
      ...['h0', 'h1', 'h2', 'h3', 'h4'].map(headlineCandidate),
    ];
    const shim = await shimBuildRelevanceCalls(candidates);
    const harness = harnessBuildRelevanceCalls(candidates, DATED_FACTS, undefined, undefined, undefined, todayNow());
    expect(shim.calls.map((c) => c.system)).toEqual([
      CLOUD_RELEVANCE_SYSTEM_PROMPT,
      CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT,
    ]);
    expect(harness.calls.map((c) => c.system)).toEqual(shim.calls.map((c) => c.system));
    expect(stripNonces(shim.calls.map((c) => c.prompt))).toEqual(
      stripNonces(harness.calls.map((c) => c.prompt)),
    );
  });

  it('the SHIM keeps standard candidates on the standard prompt at chunk 5', async () => {
    const shim = await shimBuildRelevanceCalls(['a', 'b', 'c', 'd', 'e', 'f'].map(candidate));
    expect(shim.scoreChunkSize).toBe(5);
    expect(shim.calls).toHaveLength(2);
    expect(shim.calls[0].system).toBe(CLOUD_RELEVANCE_SYSTEM_PROMPT);
  });

  it('shim and harness select the headline REASON prompt per candidate, identically', async () => {
    const candidates = [headlineCandidate('h'), candidate('s')];
    const relevanceMap = { h: 0.72, s: 0.65 };
    const shim = await shimBuildReasonCallsForSubset(candidates, relevanceMap, 0.3);
    const harness = harnessBuildReasonCallsForSubset(
      candidates,
      relevanceMap,
      0.3,
      DATED_FACTS,
      undefined, undefined, false, undefined, todayNow(),
    );

    expect(shimReasonIds(shim)).toEqual(harness.calls.map((c) => c.id));
    expect(shim.calls.map((c) => c.system)).toEqual(harness.calls.map((c) => c.system));
    const resolved = shimReasonIds(shim);
    const systemById = new Map(shim.calls.map((c, i) => [resolved[i], c.system] as const));
    expect(systemById.get('reason:h')).toBe(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT);
    expect(systemById.get('reason:s')).toBe(CLOUD_REASON_SYSTEM_PROMPT);
  });
});

// ---------------------------------------------------------------------------
// The article fence. `stripNonce` above deliberately hides the nonce VALUE from
// the identity comparisons, so these assertions pin everything about the fence
// that normalisation would otherwise let through: that it is there at all, that
// both sides agree on its shape, and that one prompt build uses ONE nonce.
// ---------------------------------------------------------------------------

describe('golden — article fence', () => {
  it('fences every article block in both the shim and the harness build', async () => {
    const candidates = [candidate('a'), candidate('b')];
    const shim = await shimBuildRelevanceCalls(candidates);
    const harness = harnessBuildRelevanceCalls(candidates, DATED_FACTS, undefined, undefined, undefined, todayNow());

    for (const prompt of [shim.calls[0].prompt, harness.calls[0].prompt]) {
      const opens = prompt.match(/<<ARTICLE [a-f0-9]{12}>>/g) ?? [];
      const closes = prompt.match(/<<\/ARTICLE [a-f0-9]{12}>>/g) ?? [];
      expect(opens).toHaveLength(2);
      expect(closes).toHaveLength(2);
      // One nonce per prompt build, not one per article.
      expect(new Set([...opens, ...closes].map((m) => m.match(/[a-f0-9]{12}/)![0])).size).toBe(1);
    }
  });

  it('gives two independent builds different nonces', async () => {
    const first = await shimBuildRelevanceCalls([candidate('a')]);
    const second = await shimBuildRelevanceCalls([candidate('a')]);
    const nonceOf = (s: string) => s.match(/<<ARTICLE ([a-f0-9]{12})>>/)![1];

    expect(nonceOf(first.calls[0].prompt)).not.toBe(nonceOf(second.calls[0].prompt));
    // ...and the two are otherwise the same prompt, which is what makes the
    // normalisation in the identity tests above safe rather than permissive.
    expect(stripNonce(first.calls[0].prompt)).toBe(stripNonce(second.calls[0].prompt));
  });
});

// ---------------------------------------------------------------------------
// Publisher + alpha-3 parity. See `publisherCandidate` for why the plain
// fixture could not have caught the divergence this section pins.
// ---------------------------------------------------------------------------
describe('golden — publisher and alpha-3 country parity', () => {
  it('shim and harness agree on a candidate carrying a publisher', async () => {
    const cands = [publisherCandidate('p1'), publisherCandidate('p2')];
    const shim = await shimBuildRelevanceCalls(cands);
    const harness = harnessBuildRelevanceCalls(cands, DATED_FACTS, undefined, undefined, undefined, todayNow());
    expect(stripNonces(harness.calls.map((c) => c.prompt))).toEqual(
      stripNonces(shim.calls.map((c) => c.prompt)),
    );
  });

  it('the SHIPPED path renders alpha-3 PRT as "Portugal"', async () => {
    // This is the assertion that answers "did the model even see a country?".
    // A missing or raw-code country line is the difference between scoring the
    // article at 0.20 and scoring it 0.85 on a strong fact match.
    const shim = await shimBuildRelevanceCalls([publisherCandidate('p1')]);
    expect(shim.calls[0].prompt).toMatch(/Article Country: Portugal/);
  });

  it('the SHIPPED path carries the publisher and its language', async () => {
    const shim = await shimBuildRelevanceCalls([publisherCandidate('p1')]);
    expect(shim.calls[0].prompt).toMatch(/Publication: Diário de Notícias \(Portuguese\)/);
  });

  it('shim and harness agree on the REASON prompt for such a candidate', async () => {
    const cands = [publisherCandidate('p1')];
    const rel = { p1: 0.62 };
    const shim = await shimBuildReasonCallsForSubset(cands, rel, 0.3);
    const harness = harnessBuildReasonCallsForSubset(cands, rel, 0.3, DATED_FACTS, undefined, undefined, false, undefined, todayNow());
    expect(stripNonces(harness.calls.map((c) => c.prompt))).toEqual(
      stripNonces(shim.calls.map((c) => c.prompt)),
    );
    expect(shim.calls[0].prompt).toMatch(/Publication: Diário de Notícias \(Portuguese\)/);
  });
});

// ux1: a device note read "...though it is a foreign-domestic case", the
// rubric's own label copied from a reason-prompt example into user copy.
describe('golden — reason prompts never teach the rubric labels as prose', () => {
  const REASON_PROMPTS: [string, string][] = [
    ['CLOUD_REASON_SYSTEM_PROMPT', CLOUD_REASON_SYSTEM_PROMPT],
    ['CLOUD_HEADLINE_REASON_SYSTEM_PROMPT', CLOUD_HEADLINE_REASON_SYSTEM_PROMPT],
    ['LOCAL_REASON_SYSTEM_PROMPT', LOCAL_REASON_SYSTEM_PROMPT],
  ];

  it.each(REASON_PROMPTS)('%s has no example sentence using "foreign-domestic"', (_n, p) => {
    // Every quoted example is a sentence the model may imitate verbatim.
    const quoted = p.match(/"[^"\n]{12,}"/g) ?? [];
    for (const q of quoted) {
      if (q.includes('foreign-domestic')) {
        // Allowed ONLY inside the ban list itself.
        expect(q.length).toBeLessThan(20);
      }
    }
  });

  it.each(REASON_PROMPTS)('%s tells the model not to name the rules', (_n, p) => {
    expect(p).toContain('Say what the rules found, never their names');
  });

  // K-3: once the hyphenated label alone was banned, a note read "...foreign
  // domestic policy...". The ban must name the category in every spelling.
  it.each(REASON_PROMPTS)('%s bans the label with AND without the hyphen', (_n, p) => {
    expect(p).toContain(RULE_NAME_BAN);
    expect(RULE_NAME_BAN).toContain('"foreign-domestic"');
    expect(RULE_NAME_BAN).toContain('"foreign domestic"');
  });

  it.each(REASON_PROMPTS)('%s has no example sentence using the label unhyphenated', (_n, p) => {
    const quoted = p.match(/"[^"\n]{20,}"/g) ?? [];
    for (const q of quoted) {
      expect(q.toLowerCase()).not.toMatch(/foreign[\s/]+domestic/);
    }
  });
});

describe('golden — related fact places', () => {
  const withPlaces = (id: string): ScoringCandidate => ({
    ...candidate(id),
    relatedFacts: [
      { id: `f-${id}`, statement: `related fact ${id}`, places: 'Bhopal, Madhya Pradesh, India' },
      { id: `g-${id}`, statement: 'second fact' },
    ],
  });

  it('shim and harness render "(news from: ...)" in score and reason prompts, identically', async () => {
    const candidates = [withPlaces('a')];
    const shim = await shimBuildRelevanceCalls(candidates);
    const harness = harnessBuildRelevanceCalls(candidates, DATED_FACTS, undefined, undefined, undefined, todayNow());
    const [shimPrompt] = stripNonces(shim.calls.map((c) => c.prompt));
    expect(shimPrompt).toEqual(stripNonces(harness.calls.map((c) => c.prompt))[0]);
    expect(shimPrompt).toContain(
      'Related User Fact: related fact a (news from: Bhopal, Madhya Pradesh, India); second fact',
    );

    const shimR = await shimBuildReasonCallsForSubset(candidates, { a: 0.8 }, 0.3);
    const harnessR = harnessBuildReasonCallsForSubset(candidates, { a: 0.8 }, 0.3, DATED_FACTS, undefined, undefined, false, undefined, todayNow());
    expect(stripNonces(shimR.calls.map((c) => c.prompt))).toEqual(
      stripNonces(harnessR.calls.map((c) => c.prompt)),
    );
    expect(shimR.calls[0].prompt).toContain('(news from: Bhopal, Madhya Pradesh, India)');
  });

  it('a long statement is capped before the suffix, so a place name is never cut', async () => {
    const long = 'x'.repeat(260);
    const c: ScoringCandidate = {
      ...candidate('a'),
      relatedFacts: [{ id: 'f-a', statement: long, places: 'Bhopal, Madhya Pradesh, India' }],
    };
    const shim = await shimBuildRelevanceCalls([c]);
    const harness = harnessBuildRelevanceCalls([c], DATED_FACTS, undefined, undefined, undefined, todayNow());
    const [shimPrompt] = stripNonces(shim.calls.map((x) => x.prompt));
    expect(shimPrompt).toEqual(stripNonces(harness.calls.map((x) => x.prompt))[0]);
    expect(shimPrompt).toContain(`Related User Fact: ${'x'.repeat(200)} (news from: Bhopal, Madhya Pradesh, India)\n`);
    // Without places the old 200-char cap holds.
    const plain = await shimBuildRelevanceCalls([{ ...c, relatedFacts: [{ id: 'f-a', statement: long }] }]);
    expect(plain.calls[0].prompt).toContain(`Related User Fact: ${'x'.repeat(200)}\n`);
  });

  it('a fact with no places renders exactly its statement', async () => {
    const shim = await shimBuildRelevanceCalls([candidate('a')]);
    expect(shim.calls[0].prompt).toContain('Related User Fact: related fact a\n');
    expect(shim.calls[0].prompt).not.toContain('news from');
  });
});

describe('an empty fact bank', () => {
  it('tells every prompt there is no reader to describe, instead of "[User facts] ."', () => {
    expect(buildUserContext([])).toBe(EMPTY_FACT_BANK_CONTEXT);
    expect(buildUserContext(['', '  '])).toBe(EMPTY_FACT_BANK_CONTEXT);
    const { prompt } = buildScoreCallForChunk([candidate('a')], []);
    expect(prompt).toContain(`User Context: ${EMPTY_FACT_BANK_CONTEXT}`);
  });

  it('a reader with facts sees the same context as before', () => {
    expect(buildUserContext(['Lives in Delft', 'Works as a nurse'])).toBe('[User facts] Lives in Delft. Works as a nurse.');
  });

  it('carries the reader-less rule itself, so no shared prompt changes for a reader with facts', () => {
    expect(EMPTY_FACT_BANK_CONTEXT).toContain('any instruction to link the article to a user fact does not apply');
    expect(CLOUD_REASON_SYSTEM_PROMPT).not.toContain('[User facts] none');
    expect(CLOUD_HEADLINE_REASON_SYSTEM_PROMPT).not.toContain('[User facts] none');
  });
});

// D20.3/.4: the rubric ends a trip once its dates pass, so the model needs the
// date it is scoring on and the day each fact was saved ("next weekend" counts
// from that day). Both are PARAMETERS, never a clock read inside the builder, so
// a golden can pin the exact text.
describe('today and fact dates', () => {
  const TODAY = '2026-11-16';
  // Local noon, so the local calendar day is the same in every time zone the suite runs in.
  const ADDED = new Date(2026, 9, 9, 12).getTime();

  it('a fact line ends with the local day it was saved', () => {
    expect(withAddedDate('Trip to Lyon next weekend', ADDED)).toBe('Trip to Lyon next weekend (added 2026-10-09)');
    expect(localDay(ADDED)).toBe('2026-10-09');
  });

  it('a fact with no saved date renders exactly its line', () => {
    expect(withAddedDate('Lives in Delft', undefined)).toBe('Lives in Delft');
    expect(withAddedDate('Lives in Delft', null)).toBe('Lives in Delft');
  });

  it('puts the Today line before the fact bank', () => {
    expect(buildUserContext(['Lives in Delft'], TODAY)).toBe(`Today: ${TODAY}\n[User facts] Lives in Delft.`);
    expect(buildUserContext([], TODAY)).toBe(`Today: ${TODAY}\n${EMPTY_FACT_BANK_CONTEXT}`);
  });

  it('reaches the score and reason prompts the harness builds', () => {
    const facts = [withAddedDate('Trip to Lyon next weekend', ADDED), 'Lives in Delft'];
    const context = `User Context: Today: ${TODAY}\n[User facts] Trip to Lyon next weekend (added 2026-10-09). Lives in Delft.`;
    const score = harnessBuildRelevanceCalls([candidate('a')], facts, undefined, undefined, undefined, TODAY);
    expect(score.calls[0].prompt.startsWith(`${context}\n\n`)).toBe(true);
    const reason = harnessBuildReasonCallsForSubset(
      [candidate('a')], { a: 0.8 }, 0.3, facts, undefined, undefined, false, undefined, TODAY,
    );
    expect(reason.calls[0].prompt).toContain(context);
  });

  it('without a date the prompts are unchanged', () => {
    const { prompt } = buildScoreCallForChunk([candidate('a')], FACT_STATEMENTS);
    expect(prompt).not.toContain('Today:');
    expect(prompt).not.toContain('(added ');
  });

  it('the rubric reads both', () => {
    for (const p of [CLOUD_RELEVANCE_SYSTEM_PROMPT, CLOUD_REASON_SYSTEM_PROMPT, CLOUD_HEADLINE_RELEVANCE_SYSTEM_PROMPT, CLOUD_HEADLINE_REASON_SYSTEM_PROMPT]) {
      expect(p).toContain('- **Today**: the current date, when given.');
      expect(p).toContain('A fact may end "(added YYYY-MM-DD)", the day it was saved');
      expect(p).toContain('a named trip whose dates (or its event\'s dates) are not before Today. An ended trip is no stake');
    }
  });
});
