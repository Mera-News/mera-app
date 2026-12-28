// What one fact's card says Mera is doing, and how far its bar is.
import { factWork, neverBack, type FactWorkFacts } from '@/components/custom/facts/fact-work';

const run = (over: { total?: string[]; known?: string[]; reading?: string[] } = {}) => ({
  runKey: 'r1',
  total: new Set(over.total ?? []),
  known: new Set(over.known ?? []),
  reading: new Set(over.reading ?? []),
});

const facts = (over: Partial<FactWorkFacts> = {}): FactWorkFacts => ({
  progress: null,
  ids: ['a', 'b'],
  run: null,
  writing: new Set(),
  syncStartedAt: null,
  topicsAt: 100,
  onPhone: false,
  held: false,
  online: true,
  unscored: true,
  ...over,
});

it('finding topics beats everything, with no bar', () => {
  const work = factWork(facts({ progress: 'finding', run: run({ total: ['a'], reading: ['a'] }) }));
  expect(work).toMatchObject({ state: 'finding', moving: true, bar: 'none' });
});

it('the tray moves only for a sync that began after the topics landed', () => {
  expect(factWork(facts({ progress: 'fetching' }))).toMatchObject({ state: 'fetching', moving: false, bar: 'none' });
  expect(factWork(facts({ progress: 'fetching', syncStartedAt: 99 }))).toMatchObject({ moving: false });
  expect(factWork(facts({ progress: 'fetching', syncStartedAt: 100 }))).toMatchObject({ moving: true, bar: 'segment' });
});

it('articles waiting to be read, none of them being read, are not reading', () => {
  const work = factWork(facts({ run: run({ total: ['a', 'b'] }) }));
  expect(work).toMatchObject({ state: 'waiting', moving: false, bar: 'none' });
});

it('reading shows the share read once there is one', () => {
  expect(factWork(facts({ run: run({ total: ['a', 'b'], reading: ['a', 'b'] }) }))).toMatchObject({
    state: 'reading',
    bar: 'segment',
  });
  expect(factWork(facts({ run: run({ total: ['a', 'b'], known: ['a'], reading: ['b'] }) }))).toMatchObject({
    state: 'reading',
    bar: 'share',
    share: 0.5,
  });
});

it("writes only for the fact whose reason is being written, and reading comes first", () => {
  expect(factWork(facts({ writing: new Set(['z']), unscored: false }))).toMatchObject({ state: null, share: 1 });
  expect(factWork(facts({ writing: new Set(['b']), unscored: false }))).toMatchObject({ state: 'writing', bar: 'none' });
  expect(factWork(facts({ writing: new Set(['a']), run: run({ total: ['b'], reading: ['b'] }) }))).toMatchObject({
    state: 'reading',
  });
});

it('offline or a used up reading says nothing', () => {
  const busy = { run: run({ total: ['a'], reading: ['a'] }), writing: new Set(['a']) };
  expect(factWork(facts({ ...busy, held: true })).state).toBeNull();
  expect(factWork(facts({ ...busy, online: false })).state).toBeNull();
});

it('the bar never goes back within a run, and starts again in the next', () => {
  const kept = new Map<string, { run: string; share: number }>();
  const at = (share: number) => ({ state: 'reading' as const, moving: true, bar: 'share' as const, share });
  expect(neverBack(kept, 'f1', 'r1', at(0.6)).share).toBe(0.6);
  // New articles joined: the truth fell, the bar holds.
  expect(neverBack(kept, 'f1', 'r1', at(0.3)).share).toBe(0.6);
  expect(neverBack(kept, 'f1', 'r2', at(0.3)).share).toBe(0.3);
});
