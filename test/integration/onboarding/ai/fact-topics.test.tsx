// useFactTopicSuggestions on the real in-memory database: only the fact's topic status. The topics
// themselves, delete, retry and Find more are ChatTopicsCard's (onboarding-facts.test.tsx).
import { act, renderHook } from '@testing-library/react-native';
import { addFact } from '@/lib/database/services/fact-service';
import { useFactTopicSuggestions } from '@/lib/hooks/use-onboarding-ai';
import { resetDatabase } from '@/test/helpers';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5)); });

beforeEach(resetDatabase);

describe('useFactTopicSuggestions', () => {
    it.each([
        ['pending', 'loading'],
        ['done', 'ready'],
        ['error', 'error'],
    ] as const)('a fact whose topics are %s reads %s, and nothing else', async (stored, status) => {
        const fact = await addFact('Lives in Amsterdam', undefined, undefined, { topicsStatus: stored });
        const h = await renderHook(() => useFactTopicSuggestions(fact.id));
        await settle();
        expect(h.result.current).toEqual({ status });
    });

    it('is ready for a null fact', async () => {
        const h = await renderHook(() => useFactTopicSuggestions(null));
        expect(h.result.current).toEqual({ status: 'ready' });
    });
});
