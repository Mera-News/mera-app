// The contrast rule, read from the source of truth (never a copy): every text
// token and every gluestack ramp step the app uses as text holds 4.5:1 on both
// `base` and `surface`, in both themes; the crimson signal (`accentMark`) holds
// 3:1 as a mark; button labels hold 4.5:1 on their fill.
//
// Tokens come from lib/theme/tokens.ts, ramps from the gluestack provider
// config, and "used as text" from every `text-<ramp>-<step>` class in app/ and
// components/. A failing ramp step names the files that use it.

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const MIN_TEXT = 4.5;
const MIN_MARK = 3;

type Mode = 'dark' | 'light';
type Hex = string;

/** Steps drawn ON a solid fill (a button or badge label), never on the page. */
const ON_FILL: Record<string, string> = {
    'typography-0': 'label on solid fills (button text compounds, badges)',
    'typography-50': 'label on solid fills',
};

function tokens(mode: Mode): Record<string, Hex> {
    const src = fs.readFileSync(path.join(ROOT, 'lib/theme/tokens.ts'), 'utf8');
    const start = src.indexOf(`    ${mode}: {`);
    if (start < 0) throw new Error(`no ${mode} block in tokens.ts`);
    const block = src.slice(start).split('\n    },')[0];
    return Object.fromEntries([...block.matchAll(/(\w+): '(#[0-9A-Fa-f]{6})'/g)].map((m) => [m[1], m[2]]));
}

function ramps(mode: Mode): Record<string, Hex> {
    const src = fs.readFileSync(path.join(ROOT, 'components/ui/gluestack-ui-provider/config.ts'), 'utf8');
    const dark = src.indexOf('dark: vars(');
    const part = mode === 'light' ? src.slice(0, dark) : src.slice(dark);
    const hex = (n: string) => Number(n).toString(16).padStart(2, '0');
    return Object.fromEntries(
        [...part.matchAll(/'--color-([a-z]+-\d+)': '(\d+) (\d+) (\d+)'/g)].map((m) => [m[1], `#${hex(m[2])}${hex(m[3])}${hex(m[4])}`]),
    );
}

function luminance(h: Hex): number {
    return [1, 3, 5]
        .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
}

export function contrast(a: Hex, b: Hex): number {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name !== 'node_modules') sourceFiles(p, out);
        } else if (/\.(tsx?|jsx?)$/.test(e.name)) {
            out.push(p);
        }
    }
    return out;
}

/** Ramp step -> the files that use it as a text colour. */
function stepsUsedAsText(known: Record<string, Hex>): Map<string, Set<string>> {
    const used = new Map<string, Set<string>>();
    for (const f of [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'components'))]) {
        if (f.includes(`${path.sep}gluestack-ui-provider${path.sep}`)) continue;
        for (const m of fs.readFileSync(f, 'utf8').matchAll(/\btext-([a-z]+-\d+)\b/g)) {
            if (!known[m[1]]) continue;
            if (!used.has(m[1])) used.set(m[1], new Set());
            used.get(m[1])!.add(path.relative(ROOT, f));
        }
    }
    return used;
}

function failures(): string[] {
    const out: string[] = [];
    const check = (label: string, fg: Hex | undefined, bg: Hex | undefined, min: number, where = '') => {
        if (!fg || !bg) {
            out.push(`${label}: missing value`);
            return;
        }
        const r = contrast(fg, bg);
        if (r < min) out.push(`${label} ${r.toFixed(2)} < ${min}${where}`);
    };
    for (const mode of ['dark', 'light'] as const) {
        const c = tokens(mode);
        const ramp = ramps(mode);
        for (const fg of ['ink', 'ink2', 'ink3', 'positive', 'warning', 'info', 'infoStrong', 'negative']) {
            for (const bg of ['base', 'surface']) check(`${mode} ${fg} on ${bg}`, c[fg], c[bg], MIN_TEXT);
        }
        // Marks: the crimson signal, and the why box's level rules (Emergency and
        // High accentMark, Medium warning). Low's rule is `line` on purpose, a quiet
        // rule: the chip's word carries the level, so it is not held to 3:1.
        for (const mark of ['accentMark', 'warning']) {
            for (const bg of ['base', 'surface']) check(`${mode} ${mark} mark on ${bg}`, c[mark], c[bg], MIN_MARK);
        }
        check(`${mode} onAccent on accent`, c.onAccent, c.accent, MIN_TEXT);
        check(`${mode} onAccent on negative`, c.onAccent, c.negative, MIN_TEXT);
        for (const [step, files] of stepsUsedAsText(ramp)) {
            if (ON_FILL[step]) continue;
            const where = ` (used in ${[...files].sort().join(', ')})`;
            for (const bg of ['base', 'surface']) check(`${mode} text-${step} on ${bg}`, ramp[step], c[bg], MIN_TEXT, where);
        }
    }
    return out;
}

describe('theme contrast', () => {
    it('measures the WCAG ratio', () => {
        expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
        expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
    });

    it('reads both themes from tokens.ts and the ramps from the provider config', () => {
        for (const mode of ['dark', 'light'] as const) {
            expect(Object.keys(tokens(mode))).toEqual(expect.arrayContaining(['base', 'surface', 'ink', 'accentMark']));
            expect(ramps(mode)['primary-400']).toMatch(/^#[0-9a-f]{6}$/);
        }
    });

    it('holds every text token, mark, label and ramp step used as text to its minimum', () => {
        expect(failures()).toEqual([]);
    });
});
