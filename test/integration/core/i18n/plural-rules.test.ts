// The phone's engine has no Intl.PluralRules (Node has one, which hid it). Remove it before i18next
// loads, as on the phone, and the counted texts must still pick each language's forms.
import ru from '@/lib/locales/ru.json';
import ar from '@/lib/locales/ar.json';

const host = Intl as { PluralRules?: typeof Intl.PluralRules };
const builtIn = host.PluralRules;
afterEach(() => {
    host.PluralRules = builtIn;
});

const load = (): typeof import('@/lib/i18n') => {
    let mod!: typeof import('@/lib/i18n');
    jest.isolateModules(() => {
        mod = require('@/lib/i18n');
    });
    return mod;
};
const weeks = (i18n: ReturnType<typeof load>, lang: string, count: number) => {
    i18n.ensureLocale(lang);
    return i18n.default.t('hygiene.summary.staleTopicNoFeed', { lng: lang, count, topic: 't', fact: 'f' });
};
const form = (dict: typeof ru | typeof ar, category: string, count: number) =>
    (dict.hygiene.summary as Record<string, string>)[`staleTopicNoFeed_${category}`]
        .replace('{{count}}', String(count))
        .replace('{{topic}}', 't')
        .replace('{{fact}}', 'f');

it('picks few, many, two and zero with no built-in plural rules', () => {
    delete host.PluralRules;
    const i18n = load();
    expect(weeks(i18n, 'ru', 2)).toBe(form(ru, 'few', 2));
    expect(weeks(i18n, 'ru', 5)).toBe(form(ru, 'many', 5));
    expect(weeks(i18n, 'ru', 21)).toBe(form(ru, 'one', 21));
    expect(weeks(i18n, 'ar', 0)).toBe(form(ar, 'zero', 0));
    expect(weeks(i18n, 'ar', 2)).toBe(form(ar, 'two', 2));
});

it('leaves a built-in one alone', () => {
    load();
    expect(host.PluralRules).toBe(builtIn);
});
