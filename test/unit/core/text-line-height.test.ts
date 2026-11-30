// Text in any script must never be clipped (owner): Devanagari, Thai and
// Arabic marks need headroom above and below Latin's, so a style object or a
// class that sets a line height under 1.3x its font size cuts them off.
// This reads the source with the TypeScript parser, so it sees real style
// objects ({ fontSize: 17, lineHeight: 22 }), `leading-none` / `leading-tight`
// classes, and `text-[Npx] leading-[Mpx]` pairs. A size computed at run time
// is not checked.
//
// BASELINE is a ratchet: the offenders found when the rule was added, per
// file. A file may not gain one, and a file that reaches zero must leave the
// list, so it only ever shrinks. New files are not on it, so they must be clean.

import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');
const MIN_RATIO = 1.3;

const BASELINE: Record<string, number> = {
    'components/custom/auth/LanguageDownloadNotice.tsx': 1,
    'components/custom/cards/ArticleOverflowMenu.tsx': 1,
    'components/custom/config-panel/DrillDownHeader.tsx': 1,
    'components/custom/feed/FeedShortcuts.tsx': 1,
    'components/custom/library/StatsPage.tsx': 3,
    'components/custom/nav/ArrangeOverlay.tsx': 1,
    'components/custom/nav/HelpButton.tsx': 1,
    'components/custom/nav/InlineChoiceChip.tsx': 1,
    'components/custom/nav/PageTitleRow.tsx': 1,
    'components/custom/notifications/NotificationSheet.tsx': 1,
    'components/custom/share-stats/StatsShareModal.tsx': 1,
    'components/custom/tracked-stories/TrackedStoriesScreen.tsx': 1,
    'components/custom/tutorials/SlideView.tsx': 1,
};

export interface TightLine {
    readonly file: string;
    readonly line: number;
    readonly why: string;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name !== 'node_modules' && e.name !== '__tests__') sourceFiles(p, out);
        } else if (/\.(tsx?|jsx?)$/.test(e.name) && !/\.test\./.test(e.name)) {
            out.push(p);
        }
    }
    return out;
}

/** Every line height under MIN_RATIO x its font size in one file's source. */
export function tightLines(file: string, source: string): TightLine[] {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const found: TightLine[] = [];
    const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    const num = (n: ts.Expression | undefined) => (n && ts.isNumericLiteral(n) ? Number(n.text) : null);
    const visit = (n: ts.Node): void => {
        if (ts.isObjectLiteralExpression(n)) {
            const prop = (k: string) =>
                n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === k);
            const size = num(prop('fontSize')?.initializer);
            const height = num(prop('lineHeight')?.initializer);
            if (size && height && height / size < MIN_RATIO) {
                found.push({ file, line: lineOf(n), why: `${size}/${height} = ${(height / size).toFixed(2)}` });
            }
        }
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
            for (const m of n.text.matchAll(/\bleading-(none|tight)\b/g)) {
                found.push({ file, line: lineOf(n), why: `class leading-${m[1]}` });
            }
            const size = n.text.match(/\btext-\[(\d+(?:\.\d+)?)px\]/);
            const height = n.text.match(/\bleading-\[(\d+(?:\.\d+)?)(px)?\]/);
            if (size && height) {
                const ratio = height[2] ? Number(height[1]) / Number(size[1]) : Number(height[1]);
                // `leading-[0px]` is gluestack's iOS TextInput reset, not a line height.
                if (Number(height[1]) > 0 && ratio < MIN_RATIO) {
                    found.push({ file, line: lineOf(n), why: `${size[0]} ${height[0]} = ${ratio.toFixed(2)}` });
                }
            }
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

function scan(): TightLine[] {
    return ['app', 'components']
        .flatMap((d) => sourceFiles(path.join(ROOT, d)))
        .flatMap((f) => tightLines(path.relative(ROOT, f), fs.readFileSync(f, 'utf8')));
}

describe('text line height', () => {
    it('finds a tight style object, class and arbitrary pair, and passes a roomy one', () => {
        const src = `
            const a = { fontSize: 17, lineHeight: 22 };
            const b = { fontSize: 17, lineHeight: 23 };
            const c = 'text-base leading-tight';
            const d = 'text-[16px] leading-[18px]';
            const e = 'text-[16px] leading-[22px] ios:leading-[0px]';
        `;
        expect(tightLines('x.tsx', src).map((h) => h.line)).toEqual([2, 4, 5]);
    });

    it('adds no clipped line anywhere, and the baseline only shrinks', () => {
        const counts: Record<string, number> = {};
        const lines: Record<string, string[]> = {};
        for (const h of scan()) {
            counts[h.file] = (counts[h.file] ?? 0) + 1;
            (lines[h.file] ??= []).push(`${h.file}:${h.line} ${h.why}`);
        }
        const over = Object.keys(counts)
            .filter((f) => counts[f] > (BASELINE[f] ?? 0))
            .flatMap((f) => lines[f]);
        expect(over).toEqual([]);
        // A baseline file that exists and is clean now leaves the list.
        const fixed = Object.keys(BASELINE).filter((f) => fs.existsSync(path.join(ROOT, f)) && !counts[f]);
        expect(fixed).toEqual([]);
    });
});
