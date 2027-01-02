// Shared by the backup seam tests (data-U12). Not a test file.
//
// A device is seeded through the app's own services, exported through the real row source, and
// restored through the real row sink, all on the in-memory DB. Only the file (a `MemoryFile`, or
// the RNFS fake in `fakes.ts`) and the cloud are stand-ins.
import * as pako from 'pako';

import database from '@/lib/database';
import { MemoryFile } from '@/test/unit/data/backup/memory-file';
import { watermelonRowSink } from '@/lib/backup/adapters/watermelon-row-sink';
import { watermelonRowSource } from '@/lib/backup/adapters/watermelon-row-source';
import { knownColumns } from '@/lib/backup/backup-service';
import { BlobWriter, openBlob } from '@/lib/backup/blob';
import {
  SECTION_ROWS_KEY,
  SECTION_TABLE_KEY,
  exportBackup,
  type ExportResult,
} from '@/lib/backup/export';
import { importBackup, type ImportResult } from '@/lib/backup/import';
import { BACKUP_FORMAT_VERSION, type BackupHeader } from '@/lib/backup/types';
import appSchema from '@/lib/database/schema';
import { addFact } from '@/lib/database/services/fact-service';
import { setPlaceRemoved, upsertLocation } from '@/lib/database/services/location-service';
import { recordDecline } from '@/lib/database/services/topic-decline-service';
import { persistAndLinkV2Suggestions } from '@/lib/database/services/article-suggestion-persist';
import { getSuggestionByArticleId } from '@/lib/database/services/article-suggestion-reads';
import { setPreferenceKind, upsertPreference } from '@/lib/database/services/publication-preference-service';
import { recordPublicationVisit } from '@/lib/database/services/publication-visit-service';
import { keepArticleForFactCheck, saveSuggestion } from '@/lib/database/services/saved-article-suggestion-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
  TOPIC_GENERATION_VERSION,
  TOPIC_GENERATION_VERSION_KEY,
} from '@/lib/database/services/topic-regeneration-service';
import { TOPIC_SIGNAL_SINCE_KEY } from '@/lib/database/services/topic-signal-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import { addBrowseCountry } from '@/lib/explore/browse-countries';
import { addBrowsePlace } from '@/lib/explore/browse-places';
import { addSuppressedScopeId } from '@/lib/explore/suppressed-scopes';
import { addPublicationTab } from '@/lib/explore/publication-tabs';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { writeHomeTown } from '@/lib/subscription/ensure-country-fact';
import type { ArticleWithClusters } from '@/lib/generated/graphql-types';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

export const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
export const OTHER_KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 99);

// ---------------------------------------------------------------------------
// Export, import, and reading the DB back
// ---------------------------------------------------------------------------

/** A real export: the production row source, an in-memory scratch file and blob. */
export async function exportDevice(
  over: { key?: Uint8Array; now?: number } = {},
): Promise<{ blob: MemoryFile; result: ExportResult }> {
  const blob = new MemoryFile();
  const result = await exportBackup({
    key: over.key ?? KEY,
    rows: watermelonRowSource,
    scratch: new MemoryFile(),
    blob,
    schemaVersion: appSchema.version,
    appVersion: '1.3.0',
    now: over.now ?? Date.now(),
  });
  return { blob, result };
}

/** A real import: the production row sink and the live schema's columns. */
export function importInto(
  blob: MemoryFile,
  over: { key?: Uint8Array; schemaVersion?: number } = {},
): Promise<ImportResult> {
  return importBackup({
    key: over.key ?? KEY,
    blob,
    sink: watermelonRowSink,
    knownColumns: knownColumns(),
    schemaVersion: over.schemaVersion ?? appSchema.version,
  });
}

/** Every raw row of a table, `id` order. `_status` and `_changed` included. */
export async function rawRows(table: string): Promise<Record<string, any>[]> {
  const raws = await database.get(table as never).query().unsafeFetchRaw();
  return (raws as Record<string, any>[]).sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/** The whole settings table as { key: value }. */
export async function settingsMap(): Promise<Record<string, string>> {
  return Object.fromEntries((await rawRows('settings')).map((r) => [r.key as string, r.value as string]));
}

/** `{ table: rowCount }` for every table in the live schema. */
export async function rowCounts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of Object.keys(appSchema.tables)) {
    out[table] = await database.get(table as never).query().fetchCount();
  }
  return out;
}

/** Writes raw rows verbatim through the real sink, in batches, for volume. */
export async function bulkCreate(table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    await watermelonRowSink.createRows(table, rows.slice(i, i + 500));
  }
}

// ---------------------------------------------------------------------------
// Decoding a blob (what is inside it, independent of the importer)
// ---------------------------------------------------------------------------

export interface Decoded {
  header: BackupHeader;
  frameCount: number;
  sections: { table: string; declared: number; rows: Record<string, any>[] }[];
}

export async function decode(blob: MemoryFile, key: Uint8Array = KEY): Promise<Decoded> {
  const opened = await openBlob(key, blob);
  const frames: Uint8Array[] = [];
  for await (const f of opened.frames()) frames.push(f);

  const inflate = new pako.Inflate();
  const chunks: Uint8Array[] = [];
  inflate.onData = (c: Uint8Array) => chunks.push(c);
  frames.forEach((f, i) => inflate.push(f, i === frames.length - 1));
  if (inflate.err) throw new Error(`inflate failed: ${inflate.msg}`);

  const joined = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    joined.set(c, at);
    at += c.length;
  }

  const sections: Decoded['sections'] = [];
  for (const line of new TextDecoder().decode(joined).split('\n')) {
    if (line === '') continue;
    const parsed = JSON.parse(line) as Record<string, any>;
    if (typeof parsed[SECTION_TABLE_KEY] === 'string') {
      sections.push({ table: parsed[SECTION_TABLE_KEY], declared: parsed[SECTION_ROWS_KEY], rows: [] });
    } else {
      sections[sections.length - 1].rows.push(parsed);
    }
  }
  return { header: opened.header, frameCount: frames.length, sections };
}

export function sectionRows(decoded: Decoded, table: string): Record<string, any>[] {
  return decoded.sections.find((s) => s.table === table)?.rows ?? [];
}

// ---------------------------------------------------------------------------
// Hand-made blobs (a build that is not this one, or a damaged file)
// ---------------------------------------------------------------------------

export const BASE_HEADER: BackupHeader = {
  formatVersion: BACKUP_FORMAT_VERSION,
  algo: 'recovery-code-v1',
  schemaVersion: appSchema.version,
  appVersion: '1.3.0',
  createdAt: 1_755_000_000_000,
  tables: [],
  plaintextBytes: 0,
};

/** Seals arbitrary NDJSON, so a blob the exporter would never write can be built on purpose. */
export async function sealedByHand(
  ndjson: string,
  header: Partial<BackupHeader> = {},
  options: { truncateDeflate?: boolean; key?: Uint8Array; rawPayload?: Uint8Array } = {},
): Promise<MemoryFile> {
  const blob = new MemoryFile();
  const bytes = new TextEncoder().encode(ndjson);
  const full: BackupHeader = { ...BASE_HEADER, plaintextBytes: bytes.length, ...header };
  const writer = new BlobWriter(options.key ?? KEY, blob, full);
  let payload = pako.deflate(bytes);
  if (options.truncateDeflate) payload = payload.slice(0, payload.length - 24);
  if (options.rawPayload) payload = new Uint8Array(options.rawPayload);
  await writer.writeFrame(payload, true);
  return blob;
}

export function section(table: string, rows: Record<string, unknown>[]): string {
  return [
    JSON.stringify({ [SECTION_TABLE_KEY]: table, [SECTION_ROWS_KEY]: rows.length }),
    ...rows.map((r) => JSON.stringify(r)),
  ]
    .map((l) => `${l}\n`)
    .join('');
}

export function stat(table: string, rows: number): { table: string; rows: number; rowsAvailable: number } {
  return { table, rows, rowsAvailable: rows };
}

/** Deterministic text deflate cannot squash, so N bytes in is roughly N bytes out. */
export function highEntropyText(bytes: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/';
  let lcg = 0x2545f491;
  let out = '';
  for (let i = 0; i < bytes; i++) {
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    out += alphabet[(lcg >>> 26) & 63];
  }
  return out;
}

export async function refusalOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (err) {
    const reason = (err as { reason?: string }).reason;
    if (reason) return reason;
    throw err;
  }
  throw new Error('expected a refusal, but the call succeeded');
}

// ---------------------------------------------------------------------------
// A realistic device, seeded through the services
// ---------------------------------------------------------------------------

function article(id: string): ArticleWithClusters {
  return {
    __typename: 'ArticleWithClusters',
    _id: id,
    clusters: [{ __typename: 'ClusterMembership', clusterId: `c-${id}`, confidence: 0.9, stableClusterId: `member-${id}` }],
    title: `Story ${id} saga${id}`,
    title_en: `Story ${id} saga${id}`,
    description_en: `Details of story ${id}`,
    article_url: `https://example.com/${id}`,
    image_url: `https://example.com/${id}.jpg`,
    country_code: 'DEU',
    publication_name: `Pub ${id}`,
    language_code: 'de',
    pubDate: new Date(Date.now() - 3_600_000).toISOString(),
    geo_tags: [],
    entities: [],
    event_type: null,
    category: null,
    maxClusterSize: 1,
  } as ArticleWithClusters;
}

/** Lands an `article_suggestions` row the way feed-sync does and reads it back. */
export async function landSuggestion(id: string): Promise<ForYouSuggestion> {
  await persistAndLinkV2Suggestions([article(id)], new Map(), {
    matchedTopics: new Map([[id, [{ topicId: `topic-${id}`, text: `topic ${id}` }]]]),
  });
  return (await getSuggestionByArticleId(id))!;
}

/** Settings a backup carries, and settings it must never carry or touch. */
export const CARRIED_SETTINGS: Record<string, string> = {
  app_language: 'de',
  startup_tab: 'world',
  'headline_depth:DE': '3',
  nav_order_world: '["country:DE","country:FR"]',
  feed_view: 'stories',
  backup_cadence: 'weekly',
};
export const DEVICE_SETTINGS: Record<string, string> = {
  cached_user_id: 'user-on-this-device',
  needs_reauth: '1',
  onboarding_done: '1',
  mera_button_corner: 'bottom-left',
  backup_provider: 'icloud',
  last_known_subscription_tier: 'starter',
};

export interface SeededDevice {
  factIds: string[];
  topicIds: string[];
  locationId: string;
  savedId: string;
  retainedArticleId: string;
  followedStoryId: string;
}

/**
 * Two facts, three topics, a home place, a publication preference, one saved article, one
 * retention row, one followed story, a publication visit, and the settings above.
 */
export async function seedDevice(): Promise<SeededDevice> {
  const f1 = await addFact('I follow Formula 1 racing', { topics: ['formula 1'] });
  const f2 = await addFact('I live in Berlin');
  const [t1, t2, t3] = await createTopics([
    { factId: f1.id, text: 'Formula 1', weight: 0.8 },
    { factId: f1.id, text: 'Grand Prix', weight: 0.6 },
    { factId: f2.id, text: 'Berlin', weight: 0.7 },
  ]);
  const place = await upsertLocation({ countryCode: 'DE' });
  await upsertPreference({ publicationName: 'Der Spiegel', sourceCountryCode: 'DE', weight: 0.8 });

  const saved = await landSuggestion('art-saved');
  await saveSuggestion(saved);
  await keepArticleForFactCheck({
    articleId: 'art-retained',
    title: 'Retained headline',
    articleUrl: 'https://example.com/art-retained',
    publicationName: 'Pub retained',
  });
  const story = await trackStory({
    articleId: 'art-follow',
    title: 'A followed story',
    originSurface: 'detail',
    topicId: t3.id,
    topicText: 'Berlin',
  });
  await recordPublicationVisit({ publicationName: 'Der Spiegel', countryCode: 'DEU', articleId: 'art-saved' });

  for (const [k, v] of Object.entries({ ...CARRIED_SETTINGS, ...DEVICE_SETTINGS })) await setSetting(k, v);

  return {
    factIds: [f1.id, f2.id],
    topicIds: [t1.id, t2.id, t3.id],
    locationId: place.id,
    savedId: saved._id,
    retainedArticleId: 'art-retained',
    followedStoryId: story.id,
  };
}

// ---------------------------------------------------------------------------
// A reader with a long history: something in every table
// ---------------------------------------------------------------------------

const AT = 1_790_000_000_000;

export interface FullReader extends SeededDevice {
  homeFactId: string;
}

/**
 * `seedDevice()` plus what an older build and months of use leave behind: a home fact, a home row and
 * other places with city and region, declined topics, starred, not preferred and subscribed
 * publications, followed stories with each keep window, chats, reading history and scored feed rows.
 * Settings are those of a reader who finished setup.
 */
export async function seedFullReader(userId: string): Promise<FullReader> {
  const base = await seedDevice();
  const [f1] = base.factIds;

  const home = await addFact('Lives in Kreuzberg, Berlin', {}, { attribute: CANONICAL_LOCATION_KEY });
  const work = await addFact('Works as a nurse in Rotterdam', { topics: ['healthcare'] }, { attribute: 'work' });
  const family = await addFact('Parents live in Pune', {}, { attribute: 'family' });
  const [nursing, pune] = await createTopics([
    { factId: work.id, text: 'Hospital staffing', weight: 0.9 },
    { factId: family.id, text: 'Pune floods', weight: 0.4 },
  ]);
  await recordDecline('Cricket', f1);
  await recordDecline('Celebrity gossip', null);

  // The rows an older build wrote, with city and region, beside seedDevice's city-less German row.
  const place = (id: string, city: string, region: string, country: string, role: string, factId: string) => ({
    id,
    city,
    region,
    country_code: country,
    role,
    weight: 1,
    valid_until: null,
    pinned_for_weather: false,
    provenance: 'user',
    source_fact_id: factId,
    created_at: AT,
    updated_at: AT,
  });
  await bulkCreate('locations', [
    place('loc-home', 'Berlin', 'Berlin', 'DE', 'home', home.id),
    place('loc-work', 'Rotterdam', 'South Holland', 'NL', 'work', work.id),
    place('loc-family', 'Pune', 'Maharashtra', 'IN', 'family', family.id),
  ]);
  await writeHomeTown({ countryCode: 'DE', region: 'Berlin', city: 'Berlin', normalized: 'berlin' });

  await setPreferenceKind('Alpha', 'boost', 'user');
  await setPreferenceKind('Bild', 'mute', 'user');
  await setPreferenceKind('The Sun', 'deprioritize', 'user');
  await upsertSubscription({ publisherId: 'c', publisherName: 'Charlie', countryCode: 'NLD', sourceNames: ['Charlie'] });
  await addPublicationTab({ publisherId: 'a', rawName: 'Alpha', countryCode: 'NLD', sourceNames: ['Alpha'] });

  await addBrowseCountry('FR');
  await addBrowseCountry('NL');
  await addBrowsePlace({ countryCode: 'NL', region: 'Utrecht', city: 'Utrecht', normalized: 'utrecht' });

  // A country the reader took away once.
  await addSuppressedScopeId('country:ITA');
  await setPlaceRemoved('IT', null, true);

  for (const [n, keep] of (['2d', '1m', 'always'] as const).entries()) {
    await trackStory({
      articleId: `art-keep-${keep}`,
      title: `Followed for ${keep}`,
      originSurface: 'chat',
      topicId: n === 0 ? nursing.id : pune.id,
      topicText: `Followed for ${keep}`,
      keepFor: keep,
    });
  }

  await landSuggestion('art-a');
  await landSuggestion('art-b');
  await database.write(async () => {
    for (const row of await database.get('article_suggestions').query().fetch()) {
      await row.update((r: any) => {
        r._setRaw('relevance', r.id === 'art-a' ? 0.83 : 0.41);
        r._setRaw('reason', `Why ${r.id} matters`);
        r._setRaw('status', 'complete');
      });
    }
  });
  await keepArticleForFactCheck({
    articleId: 'art-checked',
    title: 'Checked headline',
    articleUrl: 'https://example.com/art-checked',
    publicationName: 'Alpha',
  });
  await recordPublicationVisit({ publicationName: 'Alpha', countryCode: 'NLD', articleId: 'art-a' });

  const stamps = { created_at: AT, updated_at: AT };
  const rows: Record<string, Record<string, unknown>> = {
    conversations: { surface: 'floating', created_at: AT },
    messages: { conversation_id: 'row-conversations', role: 'user', content: 'What happened at the port?', created_at: AT },
    article_suggestion_facts: { article_suggestion_id: 'art-a', fact_id: f1, created_at: AT },
    scheduler_jobs: { task_name: 'feed-sync', status: 'completed', attempt: 1, max_attempts: 3, scheduled_at: AT, completed_at: AT },
    article_feedback: { article_id: 'art-a', sentiment: 'positive', title: 'Story art-a', processed_at: AT, created_at: AT },
    inference_jobs: { job_type: 'topic_generation', status: 'completed', priority: 1, payload_json: '{}', attempts: 1, max_attempts: 3, ...stamps },
    persona_suppressions: { pattern: 'royal family', keywords_json: '["royal"]', strength: 1, source: 'chat', status: 'active', created_at: AT },
    persona_change_log: { action_type: 'add_fact', action_json: '{}', source: 'chat', summary: 'Added a fact', reverted: false, created_at: AT },
    story_impressions: { article_id: 'art-a', surface: 'feed', opened: true, first_seen_at: AT, last_seen_at: AT, seen_count: 3 },
    notifications: { type: 'fact_removed', title: 'A note', body: 'Still here', status: 'read', source: 'app', created_at: Date.now() },
    persona_summary_strings: { text: 'A nurse who follows Formula 1', linked_fact_ids_json: '[]', linked_topic_ids_json: '[]', generated_at: AT },
    translation_cache: { source_hash: 'hash-1', target_lang: 'de', source_text: 'Port strike', translated_text: 'Hafenstreik', created_at: AT, last_used_at: AT },
    fact_checks: { article_id: 'art-checked', fact_check_id: 'fc-1', status: 'done', verdict: 'true', payload_json: '{}', requested_at: AT, resolved_at: AT },
  };
  for (const [table, row] of Object.entries(rows)) await bulkCreate(table, [{ id: `row-${table}`, ...row }]);

  const settings = {
    ...CARRIED_SETTINGS,
    app_language: 'en',
    nav_order_world: '["world","country:DE","country:FR","country:NL","pub:a","pub:c"]',
    cached_user_id: userId,
    onboarding_done: 'true',
    whats_new_seen: '1.5.0',
    push_token_fail_streak: '0',
    push_token_fail_reported: '0',
    // Their topics were rebuilt at some earlier launch, so none is owed now.
    [TOPIC_GENERATION_VERSION_KEY]: String(TOPIC_GENERATION_VERSION),
    [TOPIC_SIGNAL_SINCE_KEY]: String(AT),
  };
  for (const [k, v] of Object.entries(settings)) await setSetting(k, v);
  await database.write(async () => {
    for (const row of await database.get('settings').query().fetch()) {
      if ((row as any).key === 'needs_reauth') await row.destroyPermanently();
    }
  });

  return { ...base, homeFactId: home.id };
}

export { getSetting, setSetting };
