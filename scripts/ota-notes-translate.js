#!/usr/bin/env node
/**
 * Translate one release note into every app language, when an update is prepared:
 *
 *   node scripts/ota-notes-translate.js "<the --message you will publish>"
 *
 * Fills only the languages the note still lacks in
 * components/custom/notifications/ota-notes.json and keeps the last 10 notes.
 * Calls the Anthropic API through the `ant` CLI, as lib/locales/_generate-fragment.mjs
 * does (ANTHROPIC_API_KEY, else the signed-in profile). Only the note and the
 * app's own tab and feature names are sent.
 */
/* global __dirname */
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { appLocales, noteKey, readable, readNotesTable, missingLocales, NOTES_TABLE } = require('./ota-publish');

const LOCALES = path.resolve(__dirname, '..', 'lib', 'locales');
const MODEL = 'claude-haiku-5-5'; // rejects `temperature`
const KEPT = 10; // the most the "What's new" card lists
const PARALLEL = 8;
const ATTEMPTS = 3;

/** The words the reader sees on screen, by dictionary key. */
const TERMS = [
    'tabs.deck',
    'tabs.world',
    'tabs.exploreTitle',
    'tabs.library',
    'tabs.profile',
    'tabs.settings',
    'feed.forYouTitle',
    'nav.page.stories',
    'nav.page.inbox',
    'nav.page.stats',
    'you.settings.privateCloud',
    'you.settings.onThisPhone',
    'subscription.planStarter',
    'facts.page.title',
    'facts.addFact',
    'facts.page.feedLevel',
    'publicationPage.latest',
    'sources.topHeadlines',
    'floatingChat.title',
    'floatingChat.modeFast',
    'floatingChat.modeThinking',
    'factCheck.panelTitle',
    'backup.title',
];

const read = (file) => JSON.parse(fs.readFileSync(path.join(LOCALES, file), 'utf8'));
const at = (tree, key) => key.split('.').reduce((node, part) => node?.[part], tree);

/** One line per change: the lines written, or the items of one semicolon list. */
const changes = (message) => message.split(/[\n;]/).filter((part) => part.trim() !== '').length;

function systemPrompt(code, names, lines) {
    const language = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    return [
        `You translate the release note of the news app Mera News from English into ${language} (code ${code}).`,
        'Readers see it on the "What\'s new" card. Write it the way the Google Gemini app writes in this language: short, plain, natural.',
        `Return only the translation: exactly ${lines} line(s), one change per line, in the order given. No bullets, no numbering, no quotes, no semicolons.`,
        'Never use em dashes or en dashes.',
        'In this app "Feed" is a tab, "Stories" are news topics the reader follows, a "fact" is something the reader tells the app about themselves, and "reads" are articles to read.',
        'The app\'s own names are below. Where the note means one of them, use that exact word (adjust only its case or article), and never the everyday meaning, for example never a word for food or nourishment for the Feed tab.',
        ...names,
        'A tab, page or mode name is a name, not a phrase in the sentence. Where it is the subject, or could be read as ordinary words, say "the X tab" or "the X mode" in the target language. Above all "On this phone" is a processing mode: "On this phone now needs" means that mode needs.',
        'Keep product names such as iPhone and iPad as written.',
        code === 'de' ? 'German addresses the reader informally: du, never Sie.' : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function ant(body) {
    return new Promise((resolve, reject) => {
        const child = execFile('ant', ['messages', 'create', '--format', 'json'], { maxBuffer: 1 << 24 }, (err, stdout, stderr) => {
            if (err) return reject(new Error(`ant failed: ${stderr || err.message}`.slice(0, 300)));
            try {
                resolve(JSON.parse(stdout));
            } catch {
                reject(new Error('ant printed no JSON'));
            }
        });
        child.stdin.end(JSON.stringify(body));
    });
}

async function translate(message, { file, code }, english, usage) {
    const local = read(file);
    const names = TERMS.filter((key) => at(english, key) && at(local, key)).map(
        (key) => `- ${at(english, key)} = ${at(local, key)}`,
    );
    const lines = changes(message);
    let problem = '';
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const reply = await ant({
            model: MODEL,
            max_tokens: 4000,
            system: systemPrompt(code, names, lines),
            messages: [{ role: 'user', content: problem ? `${message}\n\n(Your last answer ${problem}. Fix that.)` : message }],
        });
        usage.input += reply.usage?.input_tokens ?? 0;
        usage.output += reply.usage?.output_tokens ?? 0;
        const text = (reply.content ?? [])
            .map((block) => block.text ?? '')
            .join('')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .join('\n');
        if (!readable(text)) problem = 'was empty or had a dash';
        else if (text.split('\n').length !== lines) problem = `did not have exactly ${lines} lines`;
        else return text;
    }
    throw new Error(`the answer ${problem}`);
}

async function main(message) {
    if (!readable(message)) {
        console.error('usage: ota-notes-translate.js "<release note, no dashes>"');
        process.exit(2);
    }
    const key = noteKey(message);
    const table = readNotesTable();
    table[key] ??= {};
    for (const old of Object.keys(table).slice(0, -KEPT)) delete table[old];
    const missing = new Set(missingLocales(message));
    const queue = appLocales().filter(({ code }) => missing.has(code));
    const english = read('en.json');
    const usage = { input: 0, output: 0 };
    let failed = 0;
    const save = () => fs.writeFileSync(NOTES_TABLE, `${JSON.stringify(table, null, 2)}\n`);
    await Promise.all(
        Array.from({ length: PARALLEL }, async () => {
            for (let locale = queue.shift(); locale; locale = queue.shift()) {
                try {
                    table[key][locale.code] = await translate(message, locale, english, usage);
                    save();
                } catch (err) {
                    failed += 1;
                    console.error(`ota-notes-translate: ${locale.code}: ${err.message}`);
                }
            }
        }),
    );
    save();
    console.log(
        `ota-notes-translate: ${missing.size - failed} of ${missing.size} languages filled, ` +
            `${usage.input} input and ${usage.output} output tokens`,
    );
    if (failed > 0) process.exit(1);
}

main(process.argv[2]);
