// The enter and exit timings every appearing object shares (owner: snappy). Numbers only, so a
// file that imports them pulls in no animation library.
export const APPEAR = {
  /** Arriving: a fade in. */
  in: 120,
  /** Leaving: a fade out, a little faster than arriving. */
  out: 90,
} as const;
