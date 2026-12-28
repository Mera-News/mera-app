// No script is clipped in first launch or onboarding (owner): every text style there that sets a line
// height sets one at least 1.4 times its size, so Devanagari matras, Thai vowels and Arabic marks fit.
// Reads the source, so a new style is held to it too.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const DIRS = ['components/custom/onboarding', 'components/custom/auth/first-launch', 'components/custom/sheets', 'components/custom/setup'];
// The hour picker moved out of onboarding (Settings shares it) but still renders there; so do the
// words setup adds to Explore.
const FILES = [...['HourChips', 'HourPicker', 'HourWheel'].map((f) => `notifications/${f}`), 'explore/ExploreTip', 'explore/NoPublications'].map(
    (f) => path.join(ROOT, 'components/custom', `${f}.tsx`),
);

function files(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
    });
}

it('every fontSize with a lineHeight has a line height of at least 1.4 times the size', () => {
    const tight: string[] = [];
    for (const file of [...DIRS.flatMap((d) => files(path.join(ROOT, d))), ...FILES]) {
        const src = fs.readFileSync(file, 'utf8');
        const consts = Object.fromEntries([...src.matchAll(/const (\w+) = (\d+);/g)].map((m) => [m[1], Number(m[2])]));
        const value = (v: string) => (/^\d+$/.test(v) ? Number(v) : consts[v]);
        for (const m of src.matchAll(/fontSize: (\w+), lineHeight: (\w+)/g)) {
            const [size, line] = [value(m[1]), value(m[2])];
            if (size === undefined || line === undefined || line < 1.4 * size) tight.push(`${path.relative(ROOT, file)}: ${m[0]}`);
        }
    }
    expect(tight).toEqual([]);
});
