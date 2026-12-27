// Setup's light: the checked-in loop (gen_setup_light.ts) has a clean seam and stays small, and anything that
// forbids motion shows its first frame instead.
import { act, render, screen } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { NavigationContext } from 'expo-router/react-navigation';

import SetupLight from '@/components/custom/setup-light/SetupLight';
import { CHECK, stillPaths } from '@/components/custom/setup-light/SetupLightStill';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { COLORS } from '@/lib/theme/tokens';
import { setAppState } from '@/test/helpers/app-state';

type Node = Record<string, any>;

/** Every animated property and every row of the file. */
function walk(node: unknown, found: Node[] = []): Node[] {
    if (!node || typeof node !== 'object') return found;
    found.push(node as Node);
    Object.values(node).forEach((child) => walk(child, found));
    return found;
}

describe.each(['dark', 'light'] as const)('the %s loop', (mode) => {
    const file = path.resolve(__dirname, `../../../assets/animations/setup-light/${mode}.json`);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));

    it('is 20 s, under 600 KB, and every layer has its own number', () => {
        expect([doc.fr, doc.op]).toEqual([60, 1200]);
        expect(fs.statSync(file).size).toBeLessThan(600 * 1024);
        expect(new Set(doc.layers.map((l: Node) => l.ind)).size).toBe(doc.layers.length);
    });

    it('ends where it begins, with no two keys at one time and no easing handles', () => {
        const animated = walk(doc.layers).filter((n) => n.a === 1);
        expect(animated.length).toBeGreaterThan(100);
        for (const { k } of animated) {
            expect([k[0].t, k[k.length - 1].t]).toEqual([0, 1200]);
            expect(k[k.length - 1].s).toEqual(k[0].s);
            expect(k.every((key: Node, n: number) => !key.i && !key.o && (!n || key.t > k[n - 1].t))).toBe(true);
        }
    });

    it('runs each row a whole number of rounds', () => {
        const rows = doc.layers.find((l: Node) => l.nm === 'grey').shapes;
        const rounds = rows.map((row: Node) =>
            row.it.filter((q: Node) => q.ty === 'gr').map((quarter: Node) => {
                const keys = quarter.it[quarter.it.length - 1].p.k;
                // A row only moves left, so a step to the right is it going back a round.
                return keys.filter((key: Node, n: number) => n && key.s[0] > keys[n - 1].s[0]).length;
            }));
        expect(rounds).toEqual([11, 11, 12, 14, 14, 13].map((n) => [n, n, n, n]));
    });

    it('fades to the page colour', () => {
        const fill = walk(doc.layers).find((n) => n.ty === 'gf')!;
        const base = [1, 3, 5].map((i) => parseInt(COLORS[mode].base.slice(i, i + 2), 16) / 255);
        fill.g.k.k.slice(1, 4).forEach((v: number, i: number) => expect(v).toBeCloseTo(base[i], 3));
    });
});

describe('SetupLight', () => {
    const loop = () => screen.getByTestId('setup-light-loop', { includeHiddenElements: true }).props;
    const state = () => [loop().autoPlay, loop().progress];
    afterEach(() => {
        useDisplayPrefsStore.setState({ liteMode: false });
        delete (globalThis as Node)._REANIMATED_IS_REDUCED_MOTION;
    });

    it('plays, and is hidden from screen readers', async () => {
        await render(<SetupLight />);
        expect(state()).toEqual([true, undefined]);
        expect(screen.queryByTestId('setup-light')).toBeNull();
    });

    it('shows the first frame in Lite mode', async () => {
        await render(<SetupLight />);
        await act(async () => useDisplayPrefsStore.setState({ liteMode: true }));
        expect(state()).toEqual([false, 0]);
    });

    it('shows the first frame under Reduce Motion', async () => {
        (globalThis as Node)._REANIMATED_IS_REDUCED_MOTION = true;
        await render(<SetupLight />);
        expect(state()).toEqual([false, 0]);
    });

    it('shows the first frame while the app is in the background', async () => {
        await render(<SetupLight />);
        await act(async () => setAppState('background'));
        expect(state()).toEqual([false, 0]);
    });

    it('shows the first frame while the page is not in front', async () => {
        const behind = { isFocused: () => false, addListener: () => () => {} };
        await render(
            <NavigationContext.Provider value={behind as never}>
                <SetupLight />
            </NavigationContext.Provider>,
        );
        expect(state()).toEqual([false, 0]);
    });
});

it('has the 28 pieces of the check on the still field, on a small phone too', () => {
    expect(CHECK.flatMap(([, xs]) => xs)).toHaveLength(28);
    // Each piece sits on a place of the field: a wrong number would leave a faint shape under a lit one.
    for (const [width, middle] of [[390, 188.5], [375, 136]]) {
        expect(stillPaths(width / 2, middle).check.match(/M/g)!.length).toBeGreaterThanOrEqual(28);
    }
    for (const [y, xs] of CHECK) {
        const row = (y - 188.5) / 13 - 0.5;
        expect(Number.isInteger(row)).toBe(true);
        for (const x of xs) expect(Math.abs((x - 195 - (row % 2 === 0 ? 7.5 : 0)) % 15)).toBe(0);
    }
});
