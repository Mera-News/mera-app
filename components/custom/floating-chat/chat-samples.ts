// The faint example on an empty page: what people tell Mera (Profile, setup, the Feed with no facts).
// Owner: the reader tells Mera whatever they like, their life or a subject they care about. Nothing about
// family. A story is offered only with a headline behind it, so no example story is kept here.

/** The About me starts (`sheets.starters.*`, endings `sheets.starterEnds.*`): setup, the Add a fact sheet and
 *  the example profile share them. Row i of the example takes every sixth start from i, so none shows twice. */
export const STARTERS = [
  'travel', 'commute', 'have', 'drive', 'club', 'fly', 'phone', 'train', 'grow', 'work', 'study', 'tellMe', 'showNews', 'care',
] as const;
/** The starts about a subject rather than the reader's life: the five on show always hold one or two. */
export const SUBJECTS: readonly (typeof STARTERS)[number][] = ['tellMe', 'showNews', 'care'];
const ENDINGS = ['a', 'b', 'c', 'd'] as const;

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
