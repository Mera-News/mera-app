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

    it('fades the grey rows to the page colour at the sides, with one gradient over them', () => {
        const names = doc.layers.map((l: Node) => l.nm);
        // Under the cone, or the sides would take the cone with them.
        expect(names).toEqual(['dot', 'lit', 'cone', 'fade', 'grey']);
        const [fill, ...more] = walk(doc.layers).filter((n) => n.ty === 'gf');
        expect(more).toHaveLength(0);
        const base = [1, 3, 5].map((i) => parseInt(COLORS[mode].base.slice(i, i + 2), 16) / 255);
        for (const stop of [1, 5, 9]) fill.g.k.k.slice(stop, stop + 3).forEach((v: number, i: number) => expect(v).toBeCloseTo(base[i], 3));
        expect(fill.g.k.k.slice(12)).toEqual([0, 1, 0.5, 0, 1, 1]); // gone in the middle, solid at the sides
    });

    // iOS (Core Animation) draws a gradient that a child group inherits in the child's own coordinates: a
    // row's gradient painted every grey shape in the page colour.
    it('gives a gradient only to the shapes beside it', () => {
        const holders = walk(doc.layers).filter((n) => Array.isArray(n.it) && n.it.some((i: Node) => i.ty === 'gf'));
        expect(holders.length).toBeGreaterThan(0);
        for (const { it } of holders) expect(it.some((i: Node) => i.ty === 'gr')).toBe(false);
    });

    // iOS caps a fill's opacity at 100 before it multiplies the group's, and a part-lit shape shows the grey one
    // under it or its own patch as a filled shape: so a shape and its patch are on or off, nothing between.
    it('has no opacity over 100, and no part-lit shape', () => {
        const opacities = walk(doc.layers).flatMap((n) => (n.o?.a === undefined ? [] : [n.o]));
        for (const { a, k } of opacities) {
            if (!a) expect(k).toBeLessThanOrEqual(100);
            else expect(k.every((key: Node) => (key.s === 0 || key.s === 100) && key.h === 1)).toBe(true);
        }
        expect(opacities.filter((o) => o.a === 1).length).toBeGreaterThan(150);
    });

    it('lights each shape as a whole, at the edge of the cone as it is drawn', () => {
        const layer = (nm: string) => doc.layers.find((l: Node) => l.nm === nm);
        // No matte: a matte lights the part of a shape that is inside, and cuts it in two.
        expect(doc.layers.some((l: Node) => l.td || l.tt)).toBe(false);
        const between = (keys: Node[], frame: number): any => {
            const n = keys.findIndex((key) => key.t > frame);
            const a = keys[n - 1], b = keys[n];
            return [a, b, (frame - a.t) / (b.t - a.t)];
        };
        const cone = layer('cone').shapes[0].it[0].ks.k;
        const quarters = layer('lit').shapes.flatMap((row: Node) => row.it.filter((q: Node) => q.ty === 'gr'));
        let switches = 0;
        for (const quarter of quarters) {
            const moves = quarter.it[quarter.it.length - 1].p.k;
            for (const shape of quarter.it.filter((n: Node) => n.ty === 'gr')) {
                // One opacity for the whole shape: its own group holds its paths and its fills.
                const keys = shape.it[shape.it.length - 1].o.k;
                const points = shape.it.filter((n: Node) => n.ty === 'sh').flatMap((n: Node) => n.ks.k.v);
                expect(walk(shape.it.slice(0, -1)).some((n) => n.ty === 'gr')).toBe(false);
                const middle = (axis: number) => (Math.min(...points.map((p: number[]) => p[axis])) + Math.max(...points.map((p: number[]) => p[axis]))) / 2;
                // How far the centre is inside the edge at a frame; below nothing is outside.
                const inside = (frame: number) => {
                    const [a, b, f] = between(moves, frame);
                    const x = middle(0) + a.s[0] + (b.s[0] - a.s[0]) * f, y = middle(1);
                    const [c, d, g] = between(cone, frame);
                    const edge = (v: number) => {
                        const top = c.s[0].v[v][0] + (d.s[0].v[v][0] - c.s[0].v[v][0]) * g;
                        return 235 + ((top - 235) * (110 - y)) / 110;
                    };
                    return Math.min(x - edge(1), edge(2) - x);
                };
                keys.forEach((key: Node, n: number) => {
                    if (!n || n === keys.length - 1 || key.s !== 100 || keys[n - 1].s !== 0) return; // the last key closes the loop
                    switches++;
                    // The drawing: half lit with the centre 2.5 pt outside the edge. Lit from that frame on.
                    expect(inside(key.t)).toBeGreaterThan(-3.1);
                    expect(inside(key.t - 1)).toBeLessThan(-1.9);
                });
            }
        }
        expect(switches).toBeGreaterThan(150);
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
