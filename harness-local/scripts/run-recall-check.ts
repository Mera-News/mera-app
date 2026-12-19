// harness-local: what a persona's feed sync asks the server for (staging, or prod via a test account).
//
//   npx tsx --tsconfig harness-local/tsconfig.json --import ./harness-local/client-paths.mjs \
//     harness-local/scripts/run-recall-check.ts --target staging --graphql-endpoint ... --auth-endpoint ... \
//     --persona <file.json> --out <file.json>
//
// --persona: {facts:[{id,statement,topics:[...]}], locations:[{countryCode,role}]}. Locations are listed
// in the order they were added; the home row always comes first whatever its place in the list.
// Builds the retrieval profile exactly as feed sync does (buildRetrievalProfile, seed weight 0.75),
// calls articleIdsForPersona in MAX_TOPICS_PER_BATCH batches and writes ids per topic and per
// headline scope. Ids only: it spends no hydration, so no daily delivery cap.

import { readFileSync, writeFileSync } from 'node:fs';

import { loadHarnessEnv } from '../config/env';
import { applyEndpointOverrides, applyTargetOverride, requireStagingTarget } from '../lib/staging-guard';
import { getAuthHeaders } from '../adapters/auth';
import { buildRetrievalProfile } from '@/lib/news-harness/scoring-engine/retrieval-profile';
import { MAX_TOPICS_PER_BATCH } from '@/lib/article-service';

const QUERY = `query P($query: PersonaQueryInput!) {
  articleIdsForPersona(query: $query) {
    topicResults { topicText articleIds matchMeta { articleId vectorScore textScore } }
    headlineResults { scope countryCode articleIds }
  }
}`;

interface PersonaFile {
  facts: { id: string; statement: string; topics: string[] }[];
  locations: { countryCode: string; role: string }[];
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  applyTargetOverride(argv);
  applyEndpointOverrides(argv);
  const arg = (k: string) => argv[argv.indexOf(k) + 1];
  const persona = JSON.parse(readFileSync(arg('--persona'), 'utf8')) as PersonaFile;
  // Prod only through a TEST account (owner-approved surface): ids only, nothing hydrated.
  const prod = argv.includes('prod');
  if (prod && !process.env.NEWS_HARNESS_TEST_ACCOUNT_HANDLE) throw new Error('prod needs a test account handle');
  const env = loadHarnessEnv(prod ? {} : { require: 'staging' });
  if (!prod) requireStagingTarget(env);

  const profile = buildRetrievalProfile({
    topics: persona.facts.flatMap((f) =>
      f.topics.map((text, i) => ({
        topicId: `${f.id}-${i}`,
        text,
        weight: 0.75,
        highPriority: false,
        factWeight: 1,
        factId: f.id,
        createdAtMs: 0,
      })),
    ),
    locations: persona.locations,
    headlineDepthByScope: {},
  });

  const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders(env)) };
  const topicResults: unknown[] = [];
  const headlineResults: unknown[] = [];
  for (let at = 0; at === 0 || at < profile.topics.length; at += MAX_TOPICS_PER_BATCH) {
    const query = {
      topics: profile.topics.slice(at, at + MAX_TOPICS_PER_BATCH).map((t) => ({ text: t.text, limit: t.limit })),
      limitPerTopic: 40,
      ...(at === 0
        ? {
            topHeadlines: {
              scopes: profile.headlineScopes.map((s) => ({ scope: s.scope, countryCode: s.countryCode ?? null })),
              limitPerScope: profile.headlineLimitPerScope,
            },
          }
        : {}),
    };
    const res = await fetch(env.graphqlEndpoint, { method: 'POST', headers, body: JSON.stringify({ query: QUERY, variables: { query } }) });
    const body = (await res.json()) as { data?: { articleIdsForPersona: { topicResults: unknown[]; headlineResults: unknown[] } }; errors?: { message: string }[] };
    if (!body.data) throw new Error(`articleIdsForPersona failed: ${res.status} ${JSON.stringify(body.errors)}`);
    topicResults.push(...body.data.articleIdsForPersona.topicResults);
    headlineResults.push(...body.data.articleIdsForPersona.headlineResults);
  }

  const topicFact = Object.fromEntries(persona.facts.flatMap((f) => f.topics.map((t) => [t, f.id])));
  writeFileSync(arg('--out'), JSON.stringify({ fetchedAt: new Date().toISOString(), profile, topicFact, topicResults, headlineResults }, null, 1));
  // eslint-disable-next-line no-console
  console.log(`topics ${profile.topics.length}, scopes ${profile.headlineScopes.length}, written ${arg('--out')}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
