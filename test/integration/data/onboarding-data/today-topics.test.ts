// "Or follow what's big today": the safety filter around the model. Faked at the deps seam: the
// onboarding suggest hook (what reaches the model, what it answers). Everything else is real.
import { renderHook } from '@testing-library/react-native';

import { isSafeTopic } from '@/lib/onboarding-data/topic-safety';
import { useTodayTopics } from '@/lib/onboarding-data/today-topics';

const mockSuggest = jest.fn();
jest.mock('@/lib/hooks/use-onboarding-ai', () => ({
    suggestFollowHints: function suggestFollowHints() {
        return Promise.resolve(null);
    },
    useOnboardingSuggest: (...args: unknown[]) => mockSuggest(...args),
}));

const SAFE = ['Rail strike halts trains', 'Housing bill passes', 'Ceasefire talks resume', 'Monsoon floods hit Assam'];

function answer(data: string[] | null, loading = false) {
    mockSuggest.mockImplementation((_run: unknown, input: unknown) =>
        input === null ? { data: null, loading: false, skipped: false } : { data, loading, skipped: data === null && !loading },
    );
}

beforeEach(() => mockSuggest.mockReset());

describe('isSafeTopic', () => {
    it.each(['Ceasefire talks', 'Monsoon floods', 'Rent prices rise', 'Election results', 'Wonen en huren', 'Weerbericht storm'])(
        'allows %s',
        (t) => expect(isSafeTopic(t)).toBe(true),
    );
    it.each([
        'Neo-Nazi cage fighting',
        'neo Nazi rally',
        'Femicide cases rise',
        'Teen stabbed in park',
        'Mass shooting suspect',
        'Terror attack trial',
        'KKK march',
        'Hate crime wave',
        'Moord in Amsterdam',
        'Vrouwenmoord stijgt',
        'Terreuraanslag Parijs',
        'Mord in Berlin',
        'Messerangriff Hamburg',
        'Attentat terroriste',
        'Asesinato en Madrid',
        'Violación en grupo',
    ])('blocks %s', (t) => expect(isSafeTopic(t)).toBe(false));
});

describe('useTodayTopics', () => {
    it('never sends an unsafe headline to the model', async () => {
        answer(['Housing']);
        await renderHook(() => useTodayTopics('NL', [...SAFE, 'Neo-Nazi cage fighting ring busted']));
        const input = mockSuggest.mock.calls.at(-1)![1] as { headlines: string[] };
        expect(input.headlines).toEqual(SAFE);
    });

    it('makes no call when fewer than three headlines are safe', async () => {
        answer(['Housing']);
        const { result } = await renderHook(() => useTodayTopics('NL', ['Rail strike', 'Housing bill', 'Man stabbed in Utrecht']));
        expect(mockSuggest.mock.calls.every((c) => c[1] === null)).toBe(true);
        expect(result.current.topics).toEqual([]);
    });

    it('makes no call without a country', async () => {
        answer(['Housing']);
        await renderHook(() => useTodayTopics(null, SAFE));
        expect(mockSuggest.mock.calls.every((c) => c[1] === null)).toBe(true);
    });

    it('drops an unsafe answer and duplicates, keeps the rest', async () => {
        answer(['Housing', 'housing', 'Neo-Nazi gangs', 'Rail strikes', 'Femicide']);
        const { result } = await renderHook(() => useTodayTopics('NL', SAFE));
        expect(result.current.topics).toEqual(['Housing', 'Rail strikes']);
    });

    it('returns at most ten', async () => {
        answer(Array.from({ length: 14 }, (_, i) => `Topic ${i}`));
        const { result } = await renderHook(() => useTodayTopics('NL', SAFE));
        expect(result.current.topics).toHaveLength(10);
    });

    it('returns none when the model is unreachable, never a fallback', async () => {
        answer(null);
        const { result } = await renderHook(() => useTodayTopics('NL', SAFE));
        expect(result.current).toEqual({ topics: [], loading: false });
    });

    it('reports loading while the model works', async () => {
        answer(null, true);
        expect((await renderHook(() => useTodayTopics('NL', SAFE))).result.current.loading).toBe(true);
    });
});
