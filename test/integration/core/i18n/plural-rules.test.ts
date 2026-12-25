// The phone's engine has no Intl.PluralRules (Node has one, which hid it). Remove it before i18next
// loads, as on the phone, and the counted texts must still pick each language's forms.
import ru from '@/lib/locales/ru.json';
import ar from '@/lib/locales/ar.json';
import ht from '@/lib/locales/ht.json';

const host = Intl as { PluralRules?: typeof Intl.PluralRules };
const builtIn = host.PluralRules!;
afterEach(() => {
    jest.restoreAllMocks();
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
const form = (dict: typeof ru | typeof ar | typeof ht, category: string, count: number) =>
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

// The package has no Haitian Creole and would take the phone's language instead.
it.each(['ht-HT', 'ru-RU'])('Haitian Creole counts in Haitian Creole on a %s phone', (phone) => {
    delete host.PluralRules;
    const NumberFormat = Intl.NumberFormat;
    jest.spyOn(Intl, 'NumberFormat').mockImplementation(((lang?: string, opt?: Intl.NumberFormatOptions) => {
        const format = new NumberFormat(lang, opt);
        const own = format.resolvedOptions();
        if (!lang) format.resolvedOptions = () => ({ ...own, locale: phone });
        return format;
    }) as never);
    const i18n = load();
    expect(weeks(i18n, 'ht', 1)).toBe(form(ht, 'one', 1));
    expect(weeks(i18n, 'ht', 3)).toBe(form(ht, 'other', 3));
});

it('counts past 1,000 as the built-in does', () => {
    delete host.PluralRules;
    const i18n = load();
    expect(weeks(i18n, 'ar', 1003)).toBe(form(ar, 'few', 1003));
    const wrong = ['ar', 'be', 'lt', 'lv', 'ro', 'mt', 'is', 'ru'].flatMap((lang) =>
        [1000, 1001, 1003, 1011, 1021, 152843].filter((n) => new host.PluralRules!(lang).select(n) !== new builtIn(lang).select(n)).map((n) => `${lang} ${n}`));
    expect(wrong).toEqual([]);
});

it('still answers for ordinals and supported languages', () => {
    delete host.PluralRules;
    load();
    const ordinal = new host.PluralRules!('en', { type: 'ordinal' });
    expect([1, 2, 3, 4, 1002].map((n) => ordinal.select(n))).toEqual(['one', 'two', 'few', 'other', 'two']);
    expect(host.PluralRules!.supportedLocalesOf(['ru', 'ht', 'zh-Hans'])).toEqual(['ru', 'zh-Hans']);
});

it('leaves a built-in one alone', () => {
    load();
    expect(host.PluralRules).toBe(builtIn);
});
