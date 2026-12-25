// Home writes, one after another. `saveCountryFact` reads and then writes, so two writers side by side (the
// trial start, question 1, the facts page) would both find no home and write two.
let last: Promise<unknown> = Promise.resolve();

/** The longest a write waits for the one before it: a write that never settles must not hold the rest. */
const WAIT_MS = 5_000;

export function inHomeQueue<T>(write: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise((resolve) => (timer = setTimeout(resolve, WAIT_MS)));
  const next = Promise.race([last, limit]).then(() => {
    clearTimeout(timer);
    return write();
  });
  last = next.catch(() => undefined);
  return next;
}

export function ensureCountryFact(code?: string, previousCode?: string | null): Promise<void> {
  return inHomeQueue(() => {
    // Lazy: the data layer opens the database.
    const { saveCountryFact } = require('@/lib/onboarding-data/answers') as typeof import('@/lib/onboarding-data/answers');
    return saveCountryFact(code, previousCode);
  });
}
