// The order of a sorted list applies outside what the reader looks at (owner). Pure: ids in, ids out.
import { MAX_ABOVE, steadyStep } from '@/components/custom/feed/use-steady-rows';

const range = (n: number, p = 'r') => Array.from({ length: n }, (_, i) => `${p}${i}`);
const see = (...ids: string[]) => new Set(ids);

/** Steps until nothing changes, checking every step on the way. */
function settle(shown: readonly string[], want: readonly string[], onScreen: ReadonlySet<string>, each?: (from: readonly string[], to: readonly string[]) => void) {
  for (let i = 0; i < 100; i++) {
    const next = steadyStep(shown, want, onScreen);
    if (next.join() === shown.join()) return shown;
    expect(new Set(next).size).toBe(next.length);
    each?.(shown, next);
    shown = next;
  }
  throw new Error('never settled');
}
/** The rows on screen are one unbroken run, in this order. */
function expectView(rows: readonly string[], ids: readonly string[]) {
  const at = rows.indexOf(ids[0]);
  expect(rows.slice(at, at + ids.length)).toEqual(ids);
}

it('a row that belongs above the view goes above it, one that belongs below goes below', () => {
  const rows = range(8);
  const want = ['new1', ...rows.slice(0, 7), 'new2', 'r7'];
  expect(steadyStep(rows, want, see('r3', 'r4'))).toEqual(want);
});

it('a row whose place is between two on screen appears there', () => {
  const rows = range(8);
  const want = [...rows.slice(0, 5), 'new', ...rows.slice(5)];
  expect(steadyStep(rows, want, see('r3', 'r4', 'r5'))).toEqual(want);
});

it('nothing lands right under the first row on screen: it may be behind the header', () => {
  const rows = range(6);
  const want = ['r0', 'r1', 'r2', 'new', 'r3', 'r4', 'r5'];
  expect(steadyStep(rows, want, see('r2', 'r3'))).toEqual(['r0', 'r1', 'new', 'r2', 'r3', 'r4', 'r5']);
});

it('a row that changes its place on screen keeps it until it leaves the screen', () => {
  const rows = range(8);
  const want = ['r4', 'r0', 'r1', 'r2', 'r3', 'r5', 'r6', 'r7'];
  expect(settle(rows, want, see('r3', 'r4', 'r5'))).toEqual(rows);
  expect(settle(rows, want, see('r6', 'r7'))).toEqual(want);
});

it('one row moving far does not take the others on screen with it', () => {
  const rows = range(10);
  // r3, the first on screen, sinks to the end: r4 and r5 decide where the rest go.
  const want = ['new', 'r0', 'r1', 'r2', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r3'];
  expect(settle(rows, want, see('r3', 'r4', 'r5'))).toEqual(['new', ...rows]);
});

it('a full reversal leaves the view as it is and sorts the rest around it', () => {
  const rows = range(12);
  const view = ['r5', 'r6', 'r7'];
  const out = settle(rows, [...rows].reverse(), see(...view));
  expectView(out, view);
  expect([...out].sort()).toEqual([...rows].sort());
});

it('a row that leaves the list goes at once, on screen too', () => {
  const rows = range(6);
  const want = rows.filter((id) => id !== 'r2');
  expect(steadyStep(rows, want, see('r2'))).toEqual(want);
});

it('many rows joining or leaving above come a few at a time, so the list keeps the view mounted', () => {
  const rows = range(30);
  const view = ['r15', 'r16'];
  const joined = [...range(20, 'n'), ...rows];
  const bounded = (from: readonly string[], to: readonly string[]) => {
    expectView(to, view);
    expect(Math.abs(to.indexOf('r15') - from.indexOf('r15'))).toBeLessThanOrEqual(MAX_ABOVE);
    // VirtualizedList moves its window by where the old first row went, and only when the count changes.
    expect(to.indexOf(from[0])).toBeLessThanOrEqual(MAX_ABOVE);
    if (to[0] !== from[0]) expect(to.length).not.toBe(from.length);
  };
  expect(settle(rows, joined, see(...view), bounded)).toEqual(joined);
  expect(settle(joined, rows, see(...view), bounded)).toEqual(rows);
});

it('the first row of the list cannot sink from under a reader further down', () => {
  const rows = range(20);
  const want = [...rows.slice(1), 'r0'];
  expect(settle(rows, want, see('r10', 'r11'))).toEqual(rows);
  expect(steadyStep(rows, want, see('r0', 'r1'), true).slice(0, 2)).toEqual(['r0', 'r1']);
});

it('at the top a new row may push the others down', () => {
  const rows = range(4);
  const want = ['r0', 'new', 'r1', 'r2', 'r3'];
  expect(steadyStep(rows, want, see('r0', 'r1'), true)).toEqual(want);
});

it('nothing on screen yet: the order as it is', () => {
  expect(steadyStep(range(3), ['r2', 'r1', 'r0', 'x'], see())).toEqual(['r2', 'r1', 'r0', 'x']);
});
