// useFactTopicSuggestions on the real in-memory database. Only the model run behind Suggest more is
// faked (it is a queue job and a gateway call, covered where it lives).
import { act, renderHook } from '@testing-library/react-native';
import { addFact } from '@/lib/database/services/fact-service';
import { createTopics, getByFact } from '@/lib/database/services/topic-service';
import { useFactTopicSuggestions } from '@/lib/hooks/use-onboarding-ai';
import { resetDatabase } from '@/test/helpers';

const mockGenerate = jest.fn();
jest.mock('@/lib/database/services/topic-planning-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-planning-service'),
    generateMoreAndWait: (...a: unknown[]) => mockGenerate(...a),
}));

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5)); });

let factId: string;
beforeEach(async () => {
    await resetDatabase();
    mockGenerate.mockReset().mockResolvedValue({ mode: 'inline', added: 0 });
    const fact = await addFact('Lives in Amsterdam');
    factId = fact.id;
});

describe('useFactTopicSuggestions', () => {
    it('shows the fact\'s active topics and drops one on remove', async () => {
        await createTopics([{ factId, text: 'Amsterdam housing', weight: 1 }, { factId, text: 'Amsterdam metro', weight: 1 }]);
        const h = await renderHook(() => useFactTopicSuggestions(factId));
        await settle();
        expect(h.result.current.topics.map((t) => t.text).sort()).toEqual(['Amsterdam housing', 'Amsterdam metro']);
        const gone = h.result.current.topics.find((t) => t.text === 'Amsterdam metro')!;
        await act(async () => { h.result.current.remove(gone.id); });
        await settle();
        expect(h.result.current.topics.map((t) => t.text)).toEqual(['Amsterdam housing']);
    });

    it('addOwn mints a user topic with a live weight, ignoring blank text', async () => {
        const h = await renderHook(() => useFactTopicSuggestions(factId));
        await act(async () => { h.result.current.addOwn('   '); h.result.current.addOwn(' Ajax '); });
        await settle();
        const rows = await getByFact(factId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ text: 'Ajax', provenance: 'user' });
        expect(rows[0].weight).toBeGreaterThan(0);
        expect(h.result.current.topics.map((t) => t.text)).toEqual(['Ajax']);
    });

    it('suggestMore runs generateMoreAndWait with the statement and skill, and reads loading meanwhile', async () => {
        let finish: (v: unknown) => void = () => {};
        mockGenerate.mockReturnValueOnce(new Promise((r) => { finish = r; }));
        const h = await renderHook(() => useFactTopicSuggestions(factId, 'topics/residence'));
        await settle();
        await act(async () => { h.result.current.suggestMore(); });
        expect(mockGenerate).toHaveBeenCalledWith(factId, 'Lives in Amsterdam', { skillId: 'topics/residence' });
        expect(h.result.current.status).toBe('loading');
        await act(async () => { finish({ mode: 'inline', added: 2 }); });
        expect(h.result.current.status).not.toBe('loading');
    });

    it('is idle for a null fact', async () => {
        const h = await renderHook(() => useFactTopicSuggestions(null));
        await act(async () => { h.result.current.suggestMore(); h.result.current.addOwn('x'); });
        expect(mockGenerate).not.toHaveBeenCalled();
        expect(h.result.current).toMatchObject({ topics: [], status: 'ready' });
    });
});
