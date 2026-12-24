/** The Sentry message of a page whose translation hit its time limit. Alone in its file: sentry-init, the app's
 *  first import, reads it to strip the event, and must not load the translator. */
export const PAGE_STALLED = 'Page translation hit its time limit';
