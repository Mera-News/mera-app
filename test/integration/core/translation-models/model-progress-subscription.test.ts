// subscribeModelProgress against a faked native module: events arrive, unsubscribe stops them,
// and a missing module or a build without addListener is a quiet no-op.
type Cb = (e: { code: string; fraction: number }) => void;
const mockState: { module: unknown } = { module: null };
jest.mock('expo-modules-core', () => ({
  __esModule: true,
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: () => mockState.module,
}));

import { subscribeModelProgress } from '@/lib/lang-packs';

const fakeModule = () => {
  const listeners = new Set<Cb>();
  return {
    listeners,
    addListener: (_e: string, cb: Cb) => {
      listeners.add(cb);
      return { remove: () => listeners.delete(cb) };
    },
    emit: (e: { code: string; fraction: number }) => listeners.forEach((cb) => cb(e)),
  };
};

describe('subscribeModelProgress', () => {
  it('delivers events and stops after unsubscribe', () => {
    const m = fakeModule();
    mockState.module = m;
    const got: [string, number][] = [];
    const off = subscribeModelProgress((c, f) => got.push([c, f]));
    m.emit({ code: 'nl', fraction: 0.25 });
    off();
    m.emit({ code: 'nl', fraction: 0.5 });
    expect(got).toEqual([['nl', 0.25]]);
  });

  it('is a no-op without the module or without addListener', () => {
    mockState.module = null;
    expect(() => subscribeModelProgress(jest.fn())()).not.toThrow();
    mockState.module = { mlkitLanguages: () => [] };
    expect(() => subscribeModelProgress(jest.fn())()).not.toThrow();
  });
});
