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
        expect(Object.keys(h.result.current).sort()).toEqual(['status', 'topics']);
    });

    it('is idle for a null fact', async () => {
        const h = await renderHook(() => useFactTopicSuggestions(null));
        expect(h.result.current).toMatchObject({ topics: [], status: 'ready' });
    });
});
