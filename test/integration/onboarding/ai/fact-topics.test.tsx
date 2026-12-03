// useFactTopicSuggestions on the real in-memory database.
import { act, renderHook } from '@testing-library/react-native';
import { addFact } from '@/lib/database/services/fact-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { useFactTopicSuggestions } from '@/lib/hooks/use-onboarding-ai';
import { resetDatabase } from '@/test/helpers';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5)); });

let factId: string;
beforeEach(async () => {
    await resetDatabase();
    const fact = await addFact('Lives in Amsterdam');
    factId = fact.id;
});

describe('useFactTopicSuggestions', () => {
    it('shows the fact\'s active topics, read only', async () => {
        await createTopics([{ factId, text: 'Amsterdam housing', weight: 1 }, { factId, text: 'Amsterdam metro', weight: 1 }]);
        const h = await renderHook(() => useFactTopicSuggestions(factId));
        await settle();
        expect(h.result.current.topics.map((t) => t.text).sort()).toEqual(['Amsterdam housing', 'Amsterdam metro']);
        expect(Object.keys(h.result.current).sort()).toEqual(['findMore', 'retry', 'status', 'topics']);
    });

    it('retry asks for the fact’s topics again, with its statement', async () => {
        const planning = jest.requireActual('@/lib/database/services/topic-planning-service');
        const again = jest.spyOn(planning, 'generateMoreAndWait').mockResolvedValue(undefined as never);
        const h = await renderHook(() => useFactTopicSuggestions(factId, 'Lives in Amsterdam'));
        await settle();
        await act(async () => h.result.current.retry());
        expect(again).toHaveBeenCalledWith(factId, 'Lives in Amsterdam');
        again.mockRestore();
    });

    it('find more says how many it added, and null when the run was skipped or failed', async () => {
        const planning = jest.requireActual('@/lib/database/services/topic-planning-service');
        const more = jest
            .spyOn(planning, 'generateMoreAndWait')
            .mockResolvedValueOnce({ mode: 'inline', added: 3 } as never)
            .mockResolvedValueOnce({ mode: 'skipped', added: 0 } as never)
            .mockRejectedValueOnce(new Error('model down'));
        const h = await renderHook(() => useFactTopicSuggestions(factId, 'Lives in Amsterdam'));
        await settle();
        await expect(h.result.current.findMore('topics/commute')).resolves.toBe(3);
        expect(more).toHaveBeenCalledWith(factId, 'Lives in Amsterdam', { skillId: 'topics/commute' });
        await expect(h.result.current.findMore()).resolves.toBeNull();
        await expect(h.result.current.findMore()).resolves.toBeNull();
        more.mockRestore();
    });

    it('is idle for a null fact', async () => {
        const h = await renderHook(() => useFactTopicSuggestions(null));
        expect(h.result.current).toMatchObject({ topics: [], status: 'ready' });
    });
});
