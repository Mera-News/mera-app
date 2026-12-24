/** The browser's Sentry messages. Alone in their file: sentry-init, the app's first import, reads them to strip
 *  these events, and must not load the translator. */
export const PAGE_STALLED = 'Page translation hit its time limit';
export const PAGE_FAILED = 'Page translation failed for every cloud batch';
export const PAGE_EMPTY = 'Page translation came back partly empty';
export const PAGE_CRASHED = 'Browser page kept crashing';
export const MODEL_FAILED = 'Language model download failed';

/** The most each may be sent in one launch, however many pages go wrong. */
export const FAULT_CAPS: Record<string, number> = {
  [PAGE_STALLED]: 3,
  [PAGE_FAILED]: 3,
  [PAGE_EMPTY]: 3,
  [PAGE_CRASHED]: 3,
  [MODEL_FAILED]: 1,
};
