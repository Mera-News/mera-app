// The home fact for the saved country, one write after another. `saveCountryFact` reads and then writes, so
// two calls side by side (the trial start, question 1, the facts page) would both find no home and write two.
let last: Promise<unknown> = Promise.resolve();

export function ensureCountryFact(code?: string, previousCode?: string | null): Promise<void> {
    const next = last.then(() => {
        // Lazy: the data layer opens the database.
        const { saveCountryFact } = require('@/lib/onboarding-data/answers') as typeof import('@/lib/onboarding-data/answers');
        return saveCountryFact(code, previousCode);
    });
    last = next.catch(() => undefined);
    return next;
}
