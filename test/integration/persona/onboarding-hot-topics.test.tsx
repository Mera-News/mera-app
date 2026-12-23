// The hottest stories the empty Follow blank offers (flow/hot-topics.ts): asked once per country from the
// country's headlines and the world's, the model faked at the screen's seam (flow/deps), the prompt built by
// the real client builder. No answer falls back to the vetted English examples.
import { renderHook, waitFor } from '@testing-library/react-native';

import type { OnboardingNews } from '@/components/custom/onboarding/flow/deps';
import { useHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { SAMPLE_LISTS } from '@/components/custom/floating-chat/chat-samples';
import { buildOnboardingPrompt } from '@/lib/onboarding-ai/prompts';
import { initI18nEn } from '@/test/helpers';

type HintsInput = { country: { code: string; name: string }; headlines: string[]; world?: string[] };
const mockHints = jest.fn<Promise<string[] | null>, [HintsInput, unknown]>();
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    // Plain labels stand for stories on the first headline; an object is passed through.
    suggestHotStories: async (input: HintsInput, opts: unknown) => {
        const out = (await mockHints(input, opts)) as (string | { label: string; headline: number })[] | null;
        return out && out.map((s) => (typeof s === 'string' ? { label: s, headline: 1 } : s));
    },
}));

type Groups = OnboardingNews['groups'];
const headline = (title: string, title_en?: string, publisherCount?: number) =>
    ({ kind: 'headline', key: title, article: { _id: title, title, title_en }, publisherCount });
const group = (kind: 'world' | 'country', status: string, titles: ReturnType<typeof headline>[]) => ({ key: kind, kind, status, cards: titles, createdAt: 0 });
const groups = (...g: ReturnType<typeof group>[]) => g as unknown as Groups;

const WORLD = group('world', 'ready', [headline('Ceasefire talks resume'), headline('Markets slide')]);
const COUNTRY = group('country', 'ready', [headline('Kabinet valt', 'Dutch cabinet falls'), headline('NS rail strike')]);

const hook = (code: string | null, initial: Groups) =>
    renderHook(({ c, g }: { c: string | null; g: Groups }) => useHotTopics(c, g), { initialProps: { c: code, g: initial } });
const vetted = (rows: string[] | null) => {
    expect(rows).toHaveLength(5);
    for (const row of rows!) expect(SAMPLE_LISTS.STORIES).toContain(row);
};

beforeAll(initI18nEn);
beforeEach(() => mockHints.mockReset());

describe('hot stories to follow', () => {
    it('asks once with the country headlines first, the world under a World headlines line, and offers the answer', async () => {
        mockHints.mockResolvedValue(['Dutch cabinet crisis', 'NS rail strike']);
        const { result } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current).toEqual({ rows: ['Dutch cabinet crisis', 'NS rail strike'], trending: ['Dutch cabinet crisis', 'NS rail strike'], loading: false, fromMera: true }));

        expect(mockHints).toHaveBeenCalledTimes(1);
        const input = mockHints.mock.calls[0][0];
        expect(input).toEqual({
            country: { code: 'NL', name: 'Netherlands' },
            // The English title when the card has one.
            headlines: ['Dutch cabinet falls', 'NS rail strike'],
            world: ['Ceasefire talks resume', 'Markets slide'],
        });
        const { prompt } = buildOnboardingPrompt({ task: 'follow-hints', country: input.country.name, headlines: input.headlines, world: input.world }, 'cloud', 'English');
        const at = (s: string) => prompt.indexOf(s);
        expect(at('Dutch cabinet falls')).toBeGreaterThan(-1);
        expect(at('Dutch cabinet falls')).toBeLessThan(at('NS rail strike'));
        expect(at('NS rail strike')).toBeLessThan(at('World headlines:'));
        expect(at('World headlines:')).toBeLessThan(at('Ceasefire talks resume'));
    });

    it('is loading while Mera is asked, and a later headline refresh asks nothing more', async () => {
        let answer: (rows: string[]) => void = () => undefined;
        mockHints.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(mockHints).toHaveBeenCalledTimes(1));
        expect(result.current).toEqual({ rows: null, trending: [], loading: true, fromMera: false });
        await waitFor(() => answer(['Dutch cabinet crisis']));
        await waitFor(() => expect(result.current.rows).toEqual(['Dutch cabinet crisis']));

        await rerender({ c: 'NL', g: groups(WORLD, group('country', 'ready', [headline('A newer headline')])) });
        expect(mockHints).toHaveBeenCalledTimes(1);
        expect(result.current.rows).toEqual(['Dutch cabinet crisis']);
    });

    it.each([
        ['no answer', null],
        ['an empty answer', []],
    ])('with %s the rows are the vetted English examples', async (_label, reply) => {
        mockHints.mockResolvedValue(reply);
        const { result } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current.rows).not.toBeNull());
        expect(result.current.loading).toBe(false);
        // Not Mera's answer: screen readers must not hear "Suggested by Mera".
        expect(result.current.fromMera).toBe(false);
        vetted(result.current.rows);
        expect(result.current.trending).toEqual([]);
    });

    it('trending is the stories with a headline, the most covered first, the country and the world in turn', async () => {
        const world = group('world', 'ready', [headline('Ceasefire talks resume', undefined, 4), headline('Markets slide', undefined, 30)]);
        const country = group('country', 'ready', [headline('Dutch cabinet falls', undefined, 3), headline('NS rail strike', undefined, 12)]);
        mockHints.mockResolvedValue([
            { label: 'Cabinet', headline: 1 },
            { label: 'Ceasefire', headline: 3 },
            { label: 'Utrecht news', headline: 0 },
            { label: 'Rail strike', headline: 2 },
            { label: 'Markets', headline: 4 },
        ] as never);
        const { result } = await hook('NL', groups(world, country));
        await waitFor(() => expect(result.current.trending).toEqual(['Rail strike', 'Markets', 'Cabinet', 'Ceasefire']));
        // Onboarding and the Follow sheet keep every row, places included, in Mera's order.
        expect(result.current.rows).toEqual(['Cabinet', 'Ceasefire', 'Utrecht news', 'Rail strike', 'Markets']);
    });

    it('a country with no headlines goes straight to the examples without asking', async () => {
        const { result } = await hook('NL', groups(WORLD, group('country', 'empty', [])));
        await waitFor(() => expect(result.current.rows).toHaveLength(5));
        expect(mockHints).not.toHaveBeenCalled();
    });

    it('with no country (the reader skipped it) the rows are the vetted examples, and nothing is asked', async () => {
        const { result } = await hook(null, groups(WORLD));
        await waitFor(() => expect(result.current.rows).not.toBeNull());
        vetted(result.current.rows);
        expect(result.current).toMatchObject({ loading: false, fromMera: false });
        expect(mockHints).not.toHaveBeenCalled();
    });

    it('a new country with no headlines drops the last country’s stories for the examples', async () => {
        mockHints.mockResolvedValue(['Dutch cabinet crisis']);
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current.rows).toEqual(['Dutch cabinet crisis']));
        await rerender({ c: 'BE', g: groups(WORLD, group('country', 'empty', [])) });
        await waitFor(() => expect(result.current.fromMera).toBe(false));
        vetted(result.current.rows);
        expect(mockHints).toHaveBeenCalledTimes(1);
    });

    it('a new country with headlines asks again, and never shows the last country’s answer meanwhile', async () => {
        mockHints.mockResolvedValueOnce(['Dutch cabinet crisis']).mockResolvedValueOnce(['Belgian strike']);
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current.rows).toEqual(['Dutch cabinet crisis']));
        await rerender({ c: 'BE', g: groups(WORLD, group('country', 'ready', [headline('Staking in België', 'Belgian strike')])) });
        expect(result.current.rows).not.toEqual(['Dutch cabinet crisis']);
        await waitFor(() => expect(result.current.rows).toEqual(['Belgian strike']));
        expect(mockHints.mock.calls[1][0].country.code).toBe('BE');
    });

    it('examples on screen stay put when the headlines arrive later: nothing is swapped under the reader', async () => {
        const { result, rerender } = await hook('NL', groups(WORLD, group('country', 'offline', [])));
        await waitFor(() => expect(result.current.rows).toHaveLength(5));
        const shown = result.current.rows;
        await rerender({ c: 'NL', g: groups(WORLD, group('country', 'loading', [])) });
        expect(result.current.rows).toEqual(shown);
        await rerender({ c: 'NL', g: groups(WORLD, COUNTRY) });
        expect(result.current.rows).toEqual(shown);
        expect(mockHints).not.toHaveBeenCalled();
    });
});
