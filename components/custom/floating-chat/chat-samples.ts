// The faint example on an empty page: what people tell Mera (Profile, the Feed
// with no facts) or what they follow (Stories, English; ChatSample translates it).
// Owner rule: the profile holds what affects the reader; anything they only like
// is a story to follow.
// The trending names date: refresh them by OTA, no native build needed.

/** The About me starts (`sheets.starters.*`, endings `sheets.starterEnds.*`): setup, the Add a fact sheet and
 *  the example profile share them. Row i of the example takes start i or i+6, so none shows twice. */
export const STARTERS = [
  'travel', 'commute', 'have', 'drive', 'club', 'fly', 'phone', 'train', 'grow', 'work', 'study',
] as const;
const ENDINGS = ['a', 'b', 'c', 'd'] as const;

// Written the way a followed story is named in the Followed stories list.
const STORIES = [
  'War in Ukraine', 'Gaza Ceasefire Talks', 'War in Sudan', 'US Midterm Results', '2028 US Presidential Race',
  'US Tariffs and Trade War', 'China and Taiwan Tensions', 'Iran Nuclear Talks', 'COP31 Climate Talks', 'Record Heatwaves',
  'Atlantic Hurricane Season', 'Artemis Moon Missions', 'SpaceX Starship Launches', 'EU AI Act Rollout', 'AI Chip Race',
  'ECB Interest Rates', 'Federal Reserve Rate Decisions', 'Dutch Housing Crisis', 'UK Cost of Living', 'NHS Waiting Lists',
  'India Economic Growth', 'Bird Flu Outbreaks', 'F1 Title Fight', 'Champions League Knockouts', 'Ajax Season',
  'Premier League Title Race', 'LA 2028 Olympics Preparations', 'UK and EU Relations', 'French Government Crisis', 'Channel Migrant Crossings',
  'Amazon Deforestation', 'Ocean Plastic Pollution', 'James Webb Telescope Discoveries', 'Quantum Computing Breakthroughs', 'Electric Cars in Europe',
  'Bitcoin Price Swings', 'Search for MH370', 'Arctic Sea Ice Decline', 'Mars Sample Return Mission', 'Global Chip Shortage',
  'Katseye', 'Olivia Rodrigo Tour Dates', 'Bad Bunny New Album', 'Taylor Swift', 'Tate McRae Tour',
  'Kimi Antonelli', 'Lakers Season', 'Arsenal Season', 'Mumbai Indians', 'Tour de France Route',
  'America’s Cup', 'Booker Prize Shortlist', 'Oscars Race', 'Chess World Championship', 'Glastonbury Tickets',
  'Eurovision 2027', 'Next Nintendo Console', 'Grammy Nominations', 'Ashes Squad Selection', 'Paris Agreement Targets',
];

export type ChatSampleKind = 'profile' | 'stories';

/** Deterministic Lehmer generator, so a seed always gives the same sample.
 *  The seed is hashed first: raw nearby seeds gave the same first pick. */
function rng(seed: number): () => number {
  let s = ((Math.imul(Math.abs(Math.floor(seed)), 2654435761) >>> 0) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function pick<T>(list: readonly T[], rand: () => number): T {
  return list[Math.floor(rand() * list.length)];
}

/** Six starts, each with one of its example endings. The caller words them. */
export function sampleProfile(seed: number): { start: (typeof STARTERS)[number]; end: (typeof ENDINGS)[number] }[] {
  const rand = rng(seed);
  return [0, 1, 2, 3, 4, 5].map((row) => ({
    start: pick(STARTERS.filter((_, i) => i % 6 === row), rand),
    end: pick(ENDINGS, rand),
  }));
}

/** Five distinct story names. */
export function sampleStories(seed: number): string[] {
  const rand = rng(seed);
  const out: string[] = [];
  while (out.length < 5) {
    const s = pick(STORIES, rand);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

export const SAMPLE_LISTS = { STORIES } as const;
