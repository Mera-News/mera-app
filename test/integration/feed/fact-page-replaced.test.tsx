// The open fact page when its fact goes away: Edit replaces it under a new id, or it is deleted
// elsewhere. Faked: the fact reads and the router.
import { act, renderHook } from '@testing-library/react-native';
import { BehaviorSubject } from 'rxjs';

import { useFactPage } from '@/components/custom/facts/useFactPage';
import { confirmDeleteFact } from '@/components/custom/facts/delete-fact';
import { initI18nEn } from '@/test/helpers';

const mockReplace = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
    router: { replace: (...a: unknown[]) => mockReplace(...a), back: () => mockBack(), canGoBack: () => true },
}));
jest.mock('@/components/custom/facts/delete-fact', () => ({ confirmDeleteFact: jest.fn() }));
const fact = (id: string) => ({ id, statement: `fact ${id}`, metadata: {}, topicsStatus: 'done' });
let mockFacts: BehaviorSubject<ReturnType<typeof fact>[]>;
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    observeFacts: () => mockFacts,
    observeFact: (id: string) => mockFacts.pipe(require('rxjs').map((all: { id: string }[]) => all.find((f) => f.id === id) ?? null)),
}));
jest.mock('@/lib/database/services/topic-planning-service', () => ({ holdFactOnScreen: () => () => {}, promisesRemoval: () => false }));

const emit = (...ids: string[]) => act(async () => mockFacts.next(ids.map(fact)));
const mount = (factId = 'f1', active = true) =>
    renderHook(({ active: on }: { active: boolean }) => useFactPage({ factId, statement: '', active: on }), {
        initialProps: { active },
    });

beforeAll(initI18nEn);
beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    mockFacts = new BehaviorSubject([fact('f1'), fact('f2')]);
});

it('a replaced fact moves the page to the new one', async () => {
    await mount();
    await emit('f9', 'f2');
    expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/logged-in/app_container/feed/interest',
        params: { factId: 'f9', statement: 'fact f9' },
    });
    expect(mockBack).not.toHaveBeenCalled();
});

it('a fact deleted elsewhere goes back, once', async () => {
    await mount();
    await emit('f2');
    await emit('f2', 'f3');
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
});

it('waits until the page is in front, so the chat over it is not replaced', async () => {
    const hook = await mount('f1', false);
    await emit('f9', 'f2');
    expect(mockReplace).not.toHaveBeenCalled();
    await hook.rerender({ active: true });
    expect(mockReplace).toHaveBeenCalledTimes(1);
});

it('a fact that never existed stays', async () => {
    await mount('gone');
    await emit('f2');
    expect(mockBack).not.toHaveBeenCalled();
});

it('Delete from the menu goes back once, not twice', async () => {
    jest.mocked(confirmDeleteFact).mockImplementation(async () => {
        mockFacts.next([fact('f2')]);
        return true;
    });
    const hook = await mount();
    hook.result.current.pendingMenu.current = 'delete';
    await act(async () => void (await hook.result.current.onMenuClosed()));
    expect(mockBack).toHaveBeenCalledTimes(1);
});
