// Hermes (iOS and Android) has no Intl.PluralRules, and without it i18next only knows "one" for 1
// and "other": few, many, two and zero never show. Only fills the gap, never replaces a built-in.
if (typeof Intl.PluralRules !== 'function') require('intl-pluralrules/polyfill');
