// i18next never falls back to a language's own "other": it takes the exact form, then the key with no
// suffix, then ENGLISH. So every counted text needs every form its language picks, and a form picked
// for several numbers has to show the number.
import fs from 'node:fs';
import path from 'node:path';

// The phone's rules, not Node's.
const host = Intl as { PluralRules?: typeof Intl.PluralRules };
const builtIn = host.PluralRules;
delete host.PluralRules;
require('@/lib/i18n/plural-rules');
const Rules = host.PluralRules!;
host.PluralRules = builtIn;

const DIR = path.resolve(__dirname, '../../../../lib/locales');
const NUMBERS = [...Array(201).keys(), 1000, 1003, 21000];
const NUMBER = /\{\{(count|formatted|n)\}\}/;
const SUFFIX = /_(zero|one|two|few|many|other)$/;

function leaves(obj: object, prefix = '', out: Record<string, string> = {}): Record<string, string> {
    for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string') out[prefix + k] = v;
        else if (v && typeof v === 'object') leaves(v, `${prefix}${k}.`, out);
    }
    return out;
}
const read = (file: string) => leaves(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')));
const en = read('en.json');
const families = Object.keys(en).filter((k) => k.endsWith('_other')).map((k) => k.replace(SUFFIX, ''));
const languages = fs.readdirSync(DIR).filter((f) => /^[a-z]{2,3}(-\w+)?\.json$/.test(f));

it('has every language and counted text', () => {
    expect(languages).toHaveLength(60);
    expect(families.length).toBeGreaterThan(60);
});

it.each(languages)('%s has each form it picks, showing the number where the form covers several', (file) => {
    const lang = file.replace('.json', '');
    const dict = read(file);
    const rules = new Rules(lang);
    const picks = new Map<string, number[]>();
    for (const n of NUMBERS) picks.set(rules.select(n), [...(picks.get(rules.select(n)) ?? []), n]);
    const wrong: string[] = [];
    for (const family of families) {
        const counted = NUMBER.test(en[`${family}_other`]);
        for (const [form, numbers] of picks) {
            const value = dict[`${family}_${form}`] ?? dict[family];
            if (value === undefined) wrong.push(`${family}_${form} is missing (${numbers[0]})`);
            else if (counted && numbers.length > 1 && !NUMBER.test(value)) wrong.push(`${family}_${form} hides the number (${numbers.slice(0, 3)})`);
        }
        // "_zero" is also what i18next takes for 0 in every language, before the form of 0.
        if (dict[`${family}_zero`] === undefined && en[`${family}_zero`] !== undefined) wrong.push(`${family}_zero is missing`);
    }
    expect(wrong).toEqual([]);
});
