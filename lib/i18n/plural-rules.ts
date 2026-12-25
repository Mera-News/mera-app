// Hermes (iOS and Android) has no Intl.PluralRules, and without it i18next only knows "one" for 1
// and "other": few, many, two and zero never show. Only fills the gap, never replaces a built-in.
if (typeof Intl.PluralRules !== 'function') {
    const Rules: Intl.PluralRulesConstructor = require('intl-pluralrules/plural-rules');
    (Intl as { PluralRules?: unknown }).PluralRules = class extends Rules {
        constructor(locales?: string | string[], options?: Intl.PluralRulesOptions) {
            // A language it lacks (ht) would take the phone's, and throw when it lacks that too. It cannot
            // read the comma in "1,003", so no grouping (it hands the options to NumberFormat).
            const known = Rules.supportedLocalesOf(locales ?? []).length > 0;
            super(known ? locales : 'en', { ...options, useGrouping: false } as Intl.PluralRulesOptions);
        }
    };
}
