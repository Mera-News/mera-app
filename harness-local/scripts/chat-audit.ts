// Multi-turn chat audit: drives the real persona loop (runAgentTurn) through
// scripted conversations, with a LIVE persona: a staged fact is taken as
// tapped (added to the facts the next turn sees), a removal card as confirmed,
// so ten turns behave like ten turns on a phone. Staging only, text-xml wire.
//
//   npx tsx --tsconfig harness-local/tsconfig.json --import ./harness-local/client-paths.mjs \
//     harness-local/scripts/chat-audit.ts --target staging --graphql-endpoint ... --auth-endpoint ... \
//     --inference-endpoint ... --scenarios <file.json> --out <dir> [--repeat 3] [--only id,id] [--lanes 4]
//
// Scenario file: [{ id, surface?: 'follow-story', webSearchOff?, persona: { facts: [{id, statement,
// attribute}], languageName? }, turns: string[] }]

import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadHarnessEnv } from '../config/env';
import { applyEndpointOverrides, applyTargetOverride, requireStagingTarget } from '../lib/staging-guard';
import { postBodyStreamTextTools, SpendLimitError } from '../lib/near-call';
import { CHAT_HEAD } from '../lib/model-catalog';
import { CHAT_REASONING_HEADROOM_TOKENS } from '@/lib/llm/constants';
import { createAgentState, runAgentTurn } from '@/lib/mera-harness/core/core';
import { createFakeTools } from '@/lib/mera-harness/eval/fake-tools';
import { loadSkill } from '@/lib/mera-harness/core/skill-loader';
import { PERSONA_SKILL_IDS } from '@/lib/mera-harness/skills/index.generated';
import { MERA_EXPLAINER_SECTIONS } from '@/lib/chat-tools/mera-explainer-content';
import type { AgentScript } from '@/lib/mera-harness/eval/types';

interface Scenario {
  id: string;
  surface?: 'follow-story';
  webSearchOff?: boolean;
  persona: { facts: { id: string; statement: string; attribute: string }[]; languageName?: string };
  turns: string[];
}

const FOLLOW_HINT = 'They opened this chat from their Followed stories page to follow a news story.';

// A small gazetteer. Unknown words resolve nothing (unavailable), logged.
const PLACES: Record<string, { locality: string; admin1: string; countryCode: string; countryName: string; bloc?: string }[]> = {
  amsterdam: [{ locality: 'Amsterdam', admin1: 'North Holland', countryCode: 'NL', countryName: 'Netherlands', bloc: 'EU' }],
  utrecht: [{ locality: 'Utrecht', admin1: 'Utrecht', countryCode: 'NL', countryName: 'Netherlands', bloc: 'EU' }],
  rotterdam: [{ locality: 'Rotterdam', admin1: 'South Holland', countryCode: 'NL', countryName: 'Netherlands', bloc: 'EU' }],
  haarlem: [{ locality: 'Haarlem', admin1: 'North Holland', countryCode: 'NL', countryName: 'Netherlands', bloc: 'EU' }],
  berlin: [{ locality: 'Berlin', admin1: 'Berlin', countryCode: 'DE', countryName: 'Germany', bloc: 'EU' }],
  porto: [{ locality: 'Porto', admin1: 'Porto', countryCode: 'PT', countryName: 'Portugal', bloc: 'EU' }],
  lisbon: [{ locality: 'Lisbon', admin1: 'Lisbon', countryCode: 'PT', countryName: 'Portugal', bloc: 'EU' }],
  mumbai: [{ locality: 'Mumbai', admin1: 'Maharashtra', countryCode: 'IN', countryName: 'India' }],
  pune: [{ locality: 'Pune', admin1: 'Maharashtra', countryCode: 'IN', countryName: 'India' }],
  delhi: [{ locality: 'New Delhi', admin1: 'Delhi', countryCode: 'IN', countryName: 'India' }],
  bhopal: [{ locality: 'Bhopal', admin1: 'Madhya Pradesh', countryCode: 'IN', countryName: 'India' }],
  newyork: [{ locality: 'New York', admin1: 'New York', countryCode: 'US', countryName: 'United States' }],
  london: [{ locality: 'London', admin1: 'England', countryCode: 'GB', countryName: 'United Kingdom' }],
  springfield: [
    { locality: 'Springfield', admin1: 'Illinois', countryCode: 'US', countryName: 'United States' },
    { locality: 'Springfield', admin1: 'Massachusetts', countryCode: 'US', countryName: 'United States' },
    { locality: 'Springfield', admin1: 'Missouri', countryCode: 'US', countryName: 'United States' },
  ],
};

const KIND_ATTR: Record<string, RegExp> = {
  residence: /location|residence/i,
  origin: /background|nationality|passport/i,
  profession: /profession|company|seniority|licenses/i,
  family: /family|children|partner|parents/i,
};

async function explainMera(args: { topics: string[] }): Promise<Record<string, unknown>> {
  const sections = MERA_EXPLAINER_SECTIONS as Record<string, string>;
  const topics = Array.isArray(args.topics) ? args.topics.slice(0, 3) : [];
  if (topics.length === 0) return { error: 'topics must be a non-empty array of topic ids', availableTopics: Object.keys(sections) };
  const unknown = topics.filter((t) => !(t in sections));
  if (unknown.length) return { error: `Unknown topic(s): ${unknown.join(', ')}`, availableTopics: Object.keys(sections) };
  return { sections: [...new Set(topics)].map((topic) => ({ topic, text: sections[topic] })) };
}

function arg(argv: string[], f: string): string | undefined {
  const i = argv.indexOf(f);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  applyTargetOverride(argv);
  applyEndpointOverrides(argv);
  const env = loadHarnessEnv({ require: 'staging' });
  requireStagingTarget(env);
  const scenarios: Scenario[] = JSON.parse(readFileSync(arg(argv, '--scenarios')!, 'utf8'));
  const only = arg(argv, '--only')?.split(',');
  const repeat = Number(arg(argv, '--repeat') ?? 1);
  const lanes = Number(arg(argv, '--lanes') ?? 4);
  const model = arg(argv, '--model') ?? CHAT_HEAD;
  // --thinking: the reader's Thinking choice. It reaches the wire ungated here; the app's transport
  // also ANDs it with the profile's harness `thinking`, which is false on the Qwen3.6 head.
  const thinking = argv.includes('--thinking');
  const out = arg(argv, '--out')!;
  mkdirSync(out, { recursive: true });
  const rowsFile = join(out, 'turns.jsonl');

  const jobs: { s: Scenario; rep: number }[] = [];
  for (let rep = 0; rep < repeat; rep++) for (const s of scenarios) if (!only || only.includes(s.id)) jobs.push({ s, rep });

  const transcripts = new Map<string, string>();
  let spent = false;

  const runOne = async ({ s, rep }: { s: Scenario; rep: number }): Promise<void> => {
    const persona = {
      facts: s.persona.facts.map((f) => ({ id: f.id, statement: f.statement, attribute: f.attribute })),
      surface: 'CONFIG' as const,
      languageName: s.persona.languageName,
    };
    const state = createAgentState(persona as never);
    state.surfaceContext = s.surface === 'follow-story' ? { kind: 'follow-story', hint: FOLLOW_HINT, context: null } : null;
    const shim = {
      id: s.id, cohort: s.id, persona: { facts: [], topics: [] }, declinedTopics: [],
      turns: s.turns.map((u, index) => ({ index, user: u, expect: { tools: [] } })),
    } as unknown as AgentScript;
    const fakes = createFakeTools(shim);
    let nextId = 1;
    const unscripted: string[] = [];
    let md = `# ${s.id} (repeat ${rep})\n\nStart facts: ${persona.facts.map((f) => f.statement).join(' | ') || 'none'}\n\n`;

    for (let ti = 0; ti < s.turns.length; ti++) {
      const userMessage = s.turns[ti];
      fakes.beginTurn(shim.turns[ti], state.turn);
      state.pendingProposal = fakes.pendingProposal();
      state.activeFilters = fakes.activeFilters();
      const staged: string[] = [];
      const removed: string[] = [];
      const port = {
        ...fakes.port,
        async findSimilarFacts(a: { kind?: string }) {
          const re = a.kind ? KIND_ATTR[a.kind] : undefined;
          const facts = state.persona.facts.filter((f) => !re || re.test(f.attribute ?? ''));
          return { candidates: facts.map((f) => ({ factId: f.id, statement: f.statement, attribute: f.attribute ?? null, overlap: 0.5 })) };
        },
        async lookupPlace(a: { query: string }) {
          const words = a.query.toLowerCase().replace(/new york/g, 'newyork').split(/[\s,]+/).filter(Boolean);
          const hit = words.find((w) => PLACES[w]);
          if (!hit) { unscripted.push(a.query); return { status: 'unavailable' as const }; }
          const rest = words.filter((w) => w !== hit && !/^(the|netherlands|india|germany|portugal|nl)$/.test(w)).join(' ');
          return { status: 'resolved' as const, places: PLACES[hit], ...(rest ? { unmatched: rest } : {}) };
        },
        async saveExtractedFacts(a: Record<string, unknown>) {
          const r = await fakes.port.saveExtractedFacts(a);
          const entries = Array.isArray(a.extracted_user_information) ? a.extracted_user_information : [];
          for (const e of entries as Record<string, unknown>[]) {
            const st = typeof e?.statement === 'string' ? e.statement : '';
            if (!st) continue;
            staged.push(`${st}${e.replaces ? ` (replaces ${e.replaces})` : ''}${e.ends_at ? ` [ends ${e.ends_at}]` : ''}`);
            // The reader taps Add (or Replace): the next turn's known facts carry it.
            if (Array.isArray((r as { accepted?: unknown }).accepted) && ((r as { accepted: string[] }).accepted).includes(st)) {
              if (typeof e.replaces === 'string') state.persona.facts = state.persona.facts.filter((f) => f.id !== e.replaces);
              state.persona.facts.unshift({ id: `n${nextId++}`, statement: st, attribute: (e.questionnaire_attribute as string) ?? 'other' } as never);
            }
          }
          return r;
        },
        async webSearch(a: { queries: string[] }) {
          return { results: (a.queries ?? []).slice(0, 4).map((q) => ({ query: q, results: [
            { title: `Latest on ${q}`, url: 'https://example-news.org/a', snippet: `Reporting on ${q} this week, with officials commenting on next steps.` },
          ] })) };
        },
        async searchNews(a: { query: string }) {
          return { headlines: [`${a.query}: what changed this week`, `${a.query}: officials respond`] };
        },
        explainMera,
        // Older clients never call it (core checks the port for the function).
        async readProfile() {
          return {
            home: state.persona.facts.filter((f) => KIND_ATTR.residence.test(f.attribute ?? '')).map((f) => f.statement),
            facts: state.persona.facts.map((f) => f.statement),
            followedStories: [],
            languages: [s.persona.languageName ?? 'English'],
          };
        },
      };
      const t0 = Date.now();
      let res;
      try {
        res = await runAgentTurn({
          state,
          userMessage,
          model,
          thinking,
          deps: {
            callModel: async (req) => {
              const toolChoice = (req as { toolChoice?: string }).toolChoice ?? 'auto';
              const body: Record<string, unknown> = {
                model,
                messages: [
                  { role: 'system', content: req.systemPrompt },
                  ...req.messages.map((m) => (m.role === 'tool' ? { role: 'user', content: m.content } : m)),
                ],
                ...(req.tools?.length ? { tools: req.tools, tool_choice: toolChoice } : {}),
                ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
                // Same headroom the app's transports add when a call thinks.
                ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens + (req.enableThinking ? CHAT_REASONING_HEADROOM_TOKENS : 0) } : {}),
                chat_template_kwargs: { enable_thinking: req.enableThinking ?? false },
              };
              if (req.tools?.length) return postBodyStreamTextTools(env.nearAiBaseUrl, env.nearAiApiKey, body, 120_000, req.onDelta, 'xml');
              return postBodyStreamTextTools(env.nearAiBaseUrl, env.nearAiApiKey, body, 120_000, req.onDelta, 'xml');
            },
            tools: { ...port, ...(s.webSearchOff ? { webSearch: undefined } : {}) } as never,
            skillIds: () => PERSONA_SKILL_IDS,
            loadSkill,
            now: () => Date.now(),
          } as never,
        });
      } catch (err) {
        if (err instanceof SpendLimitError) { spent = true; throw err; }
        md += `### T${ti} USER: ${userMessage}\n\n**THREW**: ${String(err)}\n\n`;
        appendFileSync(rowsFile, `${JSON.stringify({ id: s.id, rep, turn: ti, user: userMessage, threw: String(err) })}\n`);
        continue;
      }
      // Simulate the reader's taps: staged facts were added above by the fake's
      // copy only, so add them to the loop's persona; confirm removal cards.
      for (const leg of res.legs) {
        for (const tr of leg.toolResults ?? []) {
          const r = tr.result as Record<string, unknown> | undefined;
          if (r && Array.isArray(r.pendingFactIds)) {
            const ids = new Set(r.pendingFactIds as string[]);
            removed.push(...state.persona.facts.filter((f) => ids.has(f.id)).map((f) => f.statement));
            state.persona.facts = state.persona.facts.filter((f) => !ids.has(f.id));
          }
        }
      }
      const legs = res.legs.map((l) => `${l.role}[${l.toolCalls.map((t) => t.name).join(',')}]${l.result.error ? `!${l.result.error}` : ''}`);
      const toolArgs = res.legs.flatMap((l) => l.toolCalls.filter((t) => !['load_skill'].includes(t.name)).map((t) => `${t.name} ${t.argumentsRaw.slice(0, 400)}`));
      const row = {
        id: s.id, rep, turn: ti, user: userMessage, ms: Date.now() - t0,
        routeKind: res.routeKind, skill: res.skillLoaded, terminal: res.terminalReason,
        ack: res.acknowledgement, reply: res.reply, staged, removed, stagedSomething: res.stagedSomething,
        pendingChoice: state.turn.pendingChoice?.options.map((o) => o.text) ?? null,
        question: state.turn.pendingChoice?.question ?? null,
        proposal: fakes.pendingProposal()?.summary ?? null,
        closingLeg: res.closingLegFired, noAnswerFallback: res.noAnswerFallbackUsed,
        legs, toolArgs, unscriptedPlaces: [...unscripted],
        factsAfter: state.persona.facts.map((f) => f.statement),
      };
      unscripted.length = 0;
      appendFileSync(rowsFile, `${JSON.stringify(row)}\n`);
      md += `### T${ti} USER: ${userMessage}\n\n- route: ${row.routeKind} -> ${row.skill} | terminal ${row.terminal} | ${row.ms} ms\n- legs: ${legs.join(' ; ')}\n`;
      if (toolArgs.length) md += `- tools: ${toolArgs.map((t) => `\`${t.replace(/`/g, "'")}\``).join('\n  ')}\n`;
      if (row.ack) md += `- ack: ${row.ack}\n`;
      md += `- **reply**: ${row.reply || '(empty)'}\n`;
      if (staged.length) md += `- staged facts: ${staged.join(' | ')}\n`;
      if (removed.length) md += `- removed: ${removed.join(' | ')}\n`;
      if (row.pendingChoice) md += `- chips (${row.question ?? ''}): ${row.pendingChoice.join(' | ')}\n`;
      if (row.proposal) md += `- card: ${JSON.stringify(row.proposal)}\n`;
      if (row.unscriptedPlaces.length) md += `- unresolved place lookups: ${row.unscriptedPlaces.join(' | ')}\n`;
      md += '\n';
    }
    md += `Final facts: ${state.persona.facts.map((f) => f.statement).join(' | ')}\n`;
    transcripts.set(`${s.id}.r${rep}`, md);
    writeFileSync(join(out, `${s.id}.r${rep}.md`), md);
    console.log(`done ${s.id} r${rep}`);
  };

  const queue = [...jobs];
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (queue.length && !spent) {
      const j = queue.shift()!;
      try { await runOne(j); } catch (e) { if (e instanceof SpendLimitError) return; console.error(`${j.s.id} r${j.rep}:`, e); }
    }
  }));
  console.log(`wrote ${rowsFile}`);
  return spent ? 3 : 0;
}

if (process.argv[1]?.endsWith('chat-audit.ts')) main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
