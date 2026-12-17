// useOnboardingSuggest: debounce by mode, minChars, one controller per input aborted on a new input and
// on unmount, latest result wins. `run` is the fake (the model tasks have their own tests in the client).
import { act, renderHook } from '@testing-library/react-native';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useOnboardingSuggest } from '@/lib/hooks/use-onboarding-ai';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';

type In = { typed: string };
const tick = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
    jest.useFakeTimers();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
});
afterEach(() => jest.useRealTimers());

async function setup(initial: In | null, opts = { debounceMs: undefined as number | undefined, minChars: 2 }) {
    const signals: AbortSignal[] = [];
    const resolvers: ((v: string[] | null) => void)[] = [];
    const run = jest.fn((_input: In, o: { language: string; signal?: AbortSignal }) => {
        signals.push(o.signal!);
        return new Promise<string[] | null>((r) => resolvers.push(r));
    });
    const hook = await renderHook(({ input }: { input: In | null }) => useOnboardingSuggest(run, input, opts), { initialProps: { input: initial } });
    return { run, signals, resolvers, ...hook };
}

describe('useOnboardingSuggest', () => {
    it('waits 500 ms in cloud mode and 900 ms on device, and passes language and a signal', async () => {
        const cloud = await setup({ typed: 'hou' });
        await tick(499);
        expect(cloud.run).not.toHaveBeenCalled();
        await tick(1);
        expect(cloud.run).toHaveBeenCalledWith({ typed: 'hou' }, expect.objectContaining({ language: expect.any(String), signal: expect.any(AbortSignal) }));
        await cloud.unmount();

        useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
        const device = await setup({ typed: 'hou' });
        await tick(899);
        expect(device.run).not.toHaveBeenCalled();
        await tick(1);
        expect(device.run).toHaveBeenCalledTimes(1);
    });

    it('lets debounceMs override the mode', async () => {
        const h = await setup({ typed: 'hou' }, { debounceMs: 50, minChars: 2 });
        await tick(50);
        expect(h.run).toHaveBeenCalledTimes(1);
    });

    it('skips below minChars and stays idle on null', async () => {
        const h = await setup({ typed: 'h' });
        await tick(2000);
        expect(h.run).not.toHaveBeenCalled();
        expect(h.result.current).toEqual({ data: null, loading: false, skipped: true });
        await h.rerender({ input: null });
        await tick(2000);
        expect(h.run).not.toHaveBeenCalled();
        expect(h.result.current).toEqual({ data: null, loading: false, skipped: false });
    });

    it('aborts the earlier call on a new input and keeps only the latest result', async () => {
        const h = await setup({ typed: 'hou' });
        await tick(500);
        expect(h.result.current.loading).toBe(true);
        await h.rerender({ input: { typed: 'hous' } });
        expect(h.signals[0].aborted).toBe(true);
        await tick(500);
        expect(h.run).toHaveBeenCalledTimes(2);
        await act(async () => { h.resolvers[0](['stale']); h.resolvers[1](['fresh']); });
        expect(h.result.current).toEqual({ data: ['fresh'], loading: false, skipped: false });
    });

    it('a new input inside the pause makes no call for the old one', async () => {
        const h = await setup({ typed: 'hou' });
        await tick(300);
        await h.rerender({ input: { typed: 'hous' } });
        await tick(499);
        expect(h.run).not.toHaveBeenCalled();
        await tick(1);
        expect(h.run).toHaveBeenCalledTimes(1);
        expect(h.run.mock.calls[0][0]).toEqual({ typed: 'hous' });
    });

    it('does not re-run for an equal input object', async () => {
        const h = await setup({ typed: 'hou' });
        await tick(500);
        await h.rerender({ input: { typed: 'hou' } });
        await tick(2000);
        expect(h.run).toHaveBeenCalledTimes(1);
    });

    it('aborts on unmount and drops a late result', async () => {
        const h = await setup({ typed: 'hou' });
        await tick(500);
        await h.unmount();
        expect(h.signals[0].aborted).toBe(true);
        await act(async () => { h.resolvers[0](['late']); });
    });

    it('reads a null answer or a throw as skipped', async () => {
        const h = await setup({ typed: 'hou' });
        await tick(500);
        await act(async () => { h.resolvers[0](null); });
        expect(h.result.current).toEqual({ data: null, loading: false, skipped: true });
        h.run.mockRejectedValueOnce(new Error('boom'));
        await h.rerender({ input: { typed: 'hous' } });
        await tick(500);
        expect(h.result.current.skipped).toBe(true);
    });

    it('the very first render after a new input reports loading with no data, never the last answer', async () => {
        const renders: { data: string[] | null; loading: boolean }[] = [];
        const resolvers: ((v: string[] | null) => void)[] = [];
        const run = jest.fn(() => new Promise<string[] | null>((r) => resolvers.push(r)));
        const h = await renderHook(
            ({ input }: { input: In | null }) => {
                const s = useOnboardingSuggest(run, input, { minChars: 3 });
                renders.push(s);
                return s;
            },
            { initialProps: { input: { typed: 'hou' } as In | null } },
        );
        await tick(500);
        await act(async () => { resolvers[0](['house']); });
        expect(h.result.current.data).toEqual(['house']);
        const from = renders.length;
        await h.rerender({ input: { typed: 'hous' } });
        expect(renders[from]).toEqual({ data: null, loading: true, skipped: false });
        // Below minChars the first render is already the skip, with no stale rows.
        const short = renders.length;
        await h.rerender({ input: { typed: 'ho' } });
        expect(renders[short]).toEqual({ data: null, loading: false, skipped: true });
    });
    it('a debounce dropped to 0 (Return) after the answer keeps it and asks nothing again', async () => {
        const run = jest.fn(async () => ['house']);
        const h = await renderHook(({ ms }: { ms: number }) => useOnboardingSuggest(run, { typed: 'hou' }, { debounceMs: ms, minChars: 3 }), {
            initialProps: { ms: 500 },
        });
        await tick(500);
        expect(h.result.current).toEqual({ data: ['house'], loading: false, skipped: false });
        await h.rerender({ ms: 0 });
        await tick(500);
        expect(run).toHaveBeenCalledTimes(1);
        expect(h.result.current).toEqual({ data: ['house'], loading: false, skipped: false });
    });

    it('a debounce dropped to 0 inside the pause asks at once, once', async () => {
        const run = jest.fn(async () => ['house']);
        const h = await renderHook(({ ms }: { ms: number }) => useOnboardingSuggest(run, { typed: 'hou' }, { debounceMs: ms, minChars: 3 }), {
            initialProps: { ms: 500 },
        });
        await tick(100);
        expect(run).not.toHaveBeenCalled();
        await h.rerender({ ms: 0 });
        await tick(0);
        expect(run).toHaveBeenCalledTimes(1);
        await tick(1000);
        expect(run).toHaveBeenCalledTimes(1);
        expect(h.result.current.data).toEqual(['house']);
    });
});
