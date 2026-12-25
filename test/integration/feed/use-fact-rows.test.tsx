// What the fact rows read at each activation. Faked: the section snapshots and the reader's
// publication preferences; the store and the selector are real, its last argument recorded.
import { act, renderHook } from '@testing-library/react-native';

import { useFactRows } from '@/components/custom/facts/use-fact-rows';
import type { RankingContext } from '@/lib/feed-ordering/publication-tags';
import { buildFactRows } from '@/lib/stores/fact-rows-selector';

const mockSnapshots = { topics: new Map(), facts: new Map(), locations: new Map(), factStatements: new Map(), hasTopics: true };
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => mockSnapshots }));
let mockStars = new Map<string, number>();
let mockFails = false;
jest.mock('@/lib/user-context/user-geo-language-context', () => ({
    loadUserGeoLanguageContext: async () => {
        if (mockFails) throw new Error('no preferences');
        return { homeCountryAlpha3: null, otherCountriesAlpha3: [], appLanguageBase: 'en', publicationMultipliers: mockStars };
    },
}));
jest.mock('@/lib/stores/fact-rows-selector', () => {
    const actual = jest.requireActual('@/lib/stores/fact-rows-selector');
    return { ...actual, buildFactRows: jest.fn(actual.buildFactRows) };
});

const lastStars = () => (jest.mocked(buildFactRows).mock.lastCall?.[5] as RankingContext | undefined)?.publicationMultipliers;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const mount = () =>
    renderHook(({ active }: { active: boolean }) => useFactRows('about-you', active), { initialProps: { active: true } });

beforeEach(() => {
    mockStars = new Map();
    mockFails = false;
    jest.mocked(buildFactRows).mockClear();
});

it('reads the star preferences again at every activation', async () => {
    const hook = await mount();
    await settle();
    expect(lastStars()).toEqual(new Map());
    mockStars = new Map([['Paper a', 1.5]]);
    await hook.rerender({ active: false });
    await hook.rerender({ active: true });
    await settle();
    expect(lastStars()).toEqual(new Map([['Paper a', 1.5]]));
});

it('a failed load is tried again at the next activation', async () => {
    mockFails = true;
    const hook = await mount();
    await settle();
    expect(hook.result.current).toBeNull();
    mockFails = false;
    await hook.rerender({ active: false });
    await hook.rerender({ active: true });
    await settle();
    expect(hook.result.current).not.toBeNull();
});
