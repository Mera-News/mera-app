// A deterministic gate for any topic shown to a reader from headline or model text. A word in these
// lists never needs a second opinion: drop rather than show. War, disasters, elections, prices,
// weather and sport stay allowed. English plus nl, de, fr and es; other languages rely on the model
// prompt and on the English headlines' own stems, so they are escalated, not guessed.

/** Prefixes of violence, extremism, sexual content and hate words, with accents and hyphens folded. */
const BLOCKED_STEMS = [
    // en
    'kill', 'murder', 'homicide', 'femicide', 'shoot', 'stabb', 'rape', 'rapist', 'assault', 'massacre', 'terror',
    'bomb', 'behead', 'hostage', 'torture', 'suicide', 'abuse', 'molest', 'paedophil', 'pedophil', 'slaughter', 'lynch',
    'nazi', 'fascis', 'jihad', 'supremac', 'extremis', 'radicalis', 'radicaliz', 'sex', 'porn', 'incest', 'hate',
    'racis', 'antisemit', 'islamophob', 'homophob',
    // nl
    'moord', 'vermoord', 'doodgeschoten', 'doodsteek', 'steken', 'gestoken', 'verkracht', 'aanrand', 'terreur', 'bomm',
    'gijzel', 'martel', 'zelfdoding', 'misbruik', 'onthoofd', 'vrouwenmoord', 'doodslag', 'racism',
    // de
    'mord', 'ermordet', 'erschossen', 'erstochen', 'messerangriff', 'vergewaltig', 'anschlag', 'terroris', 'geisel',
    'folter', 'selbstmord', 'missbrauch', 'enthaupt', 'femizid', 'rechtsextrem',
    // fr
    'meurtre', 'assassin', 'tuerie', 'poignard', 'violence', 'attentat', 'otage', 'suicid', 'decapit', 'feminicide',
    'racisme',
    // es
    'asesin', 'homicid', 'matanza', 'violacion', 'violencia', 'atentado', 'rehen', 'tortur', 'feminicid', 'racismo',
    'abuso',
];

/** Whole words that are too short or too common as a prefix (stability, Hassan, Isidor). */
const BLOCKED_WORDS = new Set([
    'stab', 'stabs', 'isis', 'kkk', 'slur', 'slurs', 'bom', 'steek', 'viol', 'haat', 'haine', 'odio', 'hass',
]);

const fold = (s: string): string =>
    s
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[-_]+/g, ' ');

const STEMS = BLOCKED_STEMS.map(fold);

/** True when `text` is safe to show: no word of it is blocked. */
export function isSafeTopic(text: string): boolean {
    const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return !words.some((w) => BLOCKED_WORDS.has(w) || STEMS.some((s) => w.startsWith(s)));
}
