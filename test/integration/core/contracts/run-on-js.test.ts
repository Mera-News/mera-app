/**
 * A worklet cannot reach a native module's object: `runOnJS` given a method (`Keyboard` + `.dismiss`)
 * reads the method on the UI thread, where the object is undefined, and the app dies. Jest runs
 * worklets on the JS thread, so a behaviour test passes on that crash. This reads the source instead:
 * the first argument must be a plain function defined on the JS side.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

const ROOT = join(__dirname, '../../../..');
const METHOD_ARGUMENT = /\b(?:runOnJS|scheduleOnRN)\(\s*[\w$]+\s*(?:\??\.\s*[\w$]+|\??\.?\[)/g;

function offenders(dir: string): string[] {
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.(ts|tsx|js|jsx)$/.test(file) && !/(^|\/)node_modules\//.test(file))
        .flatMap((file) => {
            const path = join(dir, file);
            const source = readFileSync(path, 'utf8');
            return [...source.matchAll(METHOD_ARGUMENT)].map(
                (m) => `${relative(ROOT, path)}:${source.slice(0, m.index).split('\n').length} ${m[0]}`,
            );
        });
}

it.each(['app', 'components', 'lib', 'modules'])('%s/ never hands a worklet an object method to run on JS', (dir) => {
    expect(offenders(join(ROOT, dir))).toEqual([]);
});

it.each([
    ['runOnJS(Keyboard.dismiss)()', true],
    ['runOnJS(\n  ref.current?.close,\n)()', true],
    ['scheduleOnRN(Keyboard.dismiss)', true],
    ['runOnJS(onDrop)(page.id)', false],
    ['scheduleOnRN(onDrop, page.id)', false],
    ['Gesture.Tap().runOnJS(true)', false],
])('reads %j as an object method: %s', (source, caught) => {
    expect(source.match(METHOD_ARGUMENT) !== null).toBe(caught);
});
