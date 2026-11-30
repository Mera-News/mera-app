// The facts step at its seam: the real step and place search, the server faked at GraphQL. The model
// calls and the fact writer are faked at the screen's seam (flow/deps): the data area tests what a
// save writes, the model area what Mera answers; this file covers what the screen decides to save.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import FactsStep, { fillBlank } from '@/components/custom/onboarding/steps/FactsStep';
import { twoRows } from '@/components/custom/onboarding/parts/TopicSuggestions';
import { addFact } from '@/lib/database/services/fact-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

const mockSave = jest.fn(async (_statement: string, _opts?: object) => ({ factId: 'fact-1' }));
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockState = { reach: 'cloud', places: null as unknown, topics: { status: 'ready', remove: jest.fn(), suggestMore: jest.fn() } };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        saveOnboardingFact: (...args: [string, object?]) => mockSave(...args),
        cleanFact: () => mockClean(),
        useOnboardingModelReach: () => mockState.reach,
        useOnboardingSuggest: (run: { name: string }, input: unknown) =>
            input && run.name === 'suggestPlaces'
                ? { data: mockState.places, loading: false, skipped: false }
                : input && run.name === 'suggestFactHints'
                  ? { data: ['join extremist rallies'], loading: false, skipped: false }
                  : { data: null, loading: false, skipped: true },
        useFactTopicSuggestions: () => ({
            topics: [{ id: 't1', text: 'Amsterdam housing' }],
            status: mockState.topics.status,
            remove: mockState.topics.remove,
            addOwn: jest.fn(),
            suggestMore: mockState.topics.suggestMore,
        }),
    };
});

const COUNTS = { country: 'NL', follows: 3, facts: 0, sources: 0 };
const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
const place = (id: string, city: string, region: string, countryCode = 'NL') => ({
    __typename: 'Place',
    _id: id,
    city,
    region,
    countryCode,
    displayName: `${city}, ${region}`,
    normalized: city.toLowerCase(),
    population: 1,
    search_keys: [],
    latitude: null,
    longitude: null,
});

const registry = createBackRegistry();
const open = () =>
    render(
        <OnboardingBackContext.Provider value={registry}>
            <FactsStep userId="user-1" counts={COUNTS} news={NEWS} onDone={jest.fn()} />
        </OnboardingBackContext.Provider>,
    );
const type = async (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(`${testID}-input`), text);

beforeAll(initI18nEn);
beforeEach(() => {
    mockSave.mockClear();
    mockClean.mockReset().mockResolvedValue(null);
    mockState.reach = 'cloud';
    mockState.places = null;
    mockState.topics.status = 'ready';
    mockState.topics.remove.mockClear();
    mockState.topics.suggestMore.mockClear();
    server.use(
        mockGql('PlaceSearch', {
            placeSearch: [place('p1', 'Amsterdam', 'North Holland'), place('p2', 'Amstelveen', 'North Holland'), place('p3', 'Amstetten', 'Lower Austria', 'AT')],
        }),
    );
});

it('fills the blank wherever the sentence puts it', () => {
    expect(fillBlank('In the Netherlands, I live in {blank}', ' Nieuw-West ')).toBe('In the Netherlands, I live in Nieuw-West');
    expect(fillBlank('I {blank}', 'cycle to work')).toBe('I cycle to work');
    expect(twoRows([1, 2, 3, 4, 5])).toEqual([[1, 3, 5], [2, 4]]);
});

describe('the place', () => {
    it('lists the place search for the reader’s country only, and a picked row saves the place fact in English', async () => {
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'Amst');

        await screen.findByTestId('onboarding-place-place-p2');
        expect(screen.queryByTestId('onboarding-place-place-p3')).toBeNull();

        await fireEvent.press(screen.getByTestId('onboarding-place-place-p2'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I live in Amstelveen, North Holland, Netherlands', { place: true }));
        await screen.findByTestId('onboarding-facts-topics');
        expect(screen.queryByText('You just created your first fact!')).toBeNull();
        expect(screen.getByText('Mera will keep an eye out for news regarding')).toBeTruthy();
    });

    it('typing a whole city offers "All of <city>"', async () => {
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'Amsterdam');
        expect(await screen.findByText('All of Amsterdam')).toBeTruthy();
    });

    it('typed text with nothing to offer and Mera unreachable saves as written, with no pick view', async () => {
        mockState.reach = 'none';
        server.use(mockGql('PlaceSearch', { placeSearch: [] }));
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'Nieuw-West');
        await fireEvent.press(screen.getByTestId('onboarding-place-submit'));

        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('In the Netherlands, I live in Nieuw-West', { place: true }));
        expect(screen.queryByTestId('onboarding-pick')).toBeNull();
    });

    it('typed text with Mera’s places asks which one; her rows say what kind of place; Keep stores the text as written', async () => {
        server.use(mockGql('PlaceSearch', { placeSearch: [] }));
        mockState.places = [{ name: 'Nieuw-West, Amsterdam', kind: 'A district of Amsterdam', city: {} }];
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'nieuw west');
        await fireEvent.press(screen.getByTestId('onboarding-place-submit'));

        await screen.findByText('Which one do you mean?');
        expect(screen.getByText('You wrote "nieuw west"')).toBeTruthy();
        expect(screen.getByText('A district of Amsterdam')).toBeTruthy();

        await fireEvent.press(screen.getByTestId('onboarding-pick-keep'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('In the Netherlands, I live in nieuw west', { place: true }));
    });

    it('Back closes the pick view and keeps what was typed', async () => {
        server.use(mockGql('PlaceSearch', { placeSearch: [] }));
        mockState.places = [{ name: 'Nieuw-West, Amsterdam', kind: 'A district of Amsterdam', city: {} }];
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'nieuw west');
        await fireEvent.press(screen.getByTestId('onboarding-place-submit'));
        await screen.findByTestId('onboarding-pick');

        await act(() => void registry.closeTop());
        await screen.findByTestId('onboarding-facts-place');
        expect(screen.getByTestId('onboarding-place-input').props.value).toBe('nieuw west');
        expect(mockSave).not.toHaveBeenCalled();
    });
});

describe('the topics for the first fact', () => {
    it('a chip’s x removes the topic; a failed Suggest more offers a retry; the arrow moves on to more facts', async () => {
        mockState.topics.status = 'error';
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'Amst');
        await fireEvent.press(await screen.findByTestId('onboarding-place-place-p1'));
        await screen.findByTestId('onboarding-facts-topics');

        await fireEvent.press(screen.getByTestId('onboarding-topic-remove-t1'));
        expect(mockState.topics.remove).toHaveBeenCalledWith('t1');
        await fireEvent.press(screen.getByTestId('onboarding-topic-retry'));
        expect(mockState.topics.suggestMore).toHaveBeenCalled();

        await fireEvent.press(screen.getByTestId('onboarding-topics-done'));
        await screen.findByTestId('onboarding-facts-more');
    });
});

describe('more facts', () => {
    beforeEach(async () => {
        await addFact('I live in Amsterdam, North Holland, Netherlands', undefined, { attribute: CANONICAL_LOCATION_KEY });
    });

    it('with a place fact on file the step opens on "I ___", hinting only a vetted example', async () => {
        await open();
        await screen.findByTestId('onboarding-facts-more');
        // A model hint never reaches the field, whatever it says.
        expect(screen.getByTestId('onboarding-fact-input').props.placeholder).toBe('work in healthcare');
    });

    it('Mera’s versions are offered; a tap saves the English statement with its skill and clears the top', async () => {
        mockClean.mockResolvedValue([
            { display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' },
            { display: 'Ik fiets', statement: 'I cycle', skillId: 'topics/interest' },
        ]);
        await open();
        await screen.findByTestId('onboarding-facts-more');
        await type('onboarding-fact', 'fiets naar werk');
        await fireEvent.press(screen.getByTestId('onboarding-fact-submit'));

        await screen.findByText('Which one fits you best?');
        await fireEvent.press(screen.getByTestId('onboarding-pick-fact-0'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I cycle to work', { skillId: 'topics/commute' }));
        await screen.findByTestId('onboarding-facts-more');
        expect(screen.getByTestId('onboarding-fact-input').props.value).toBe('');
    });

    it('Mera with nothing to offer saves the sentence as written', async () => {
        await open();
        await screen.findByTestId('onboarding-facts-more');
        await type('onboarding-fact', 'commute to Zuidas');
        await fireEvent.press(screen.getByTestId('onboarding-fact-submit'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I commute to Zuidas', {}));
    });
});

describe('a Japanese reader', () => {
    // Device pass: in Japanese the place step did not move on to more facts.
    beforeEach(async () => {
        const i18n = (await import('@/lib/i18n')).default;
        await i18n.changeLanguage('ja');
    });
    afterEach(async () => {
        const i18n = (await import('@/lib/i18n')).default;
        await i18n.changeLanguage('en');
    });

    it('a typed place with no match saves as written, and the arrow leads on to more facts', async () => {
        mockState.reach = 'none';
        server.use(mockGql('PlaceSearch', { placeSearch: [] }));
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await type('onboarding-place', 'ユトレヒト');
        await fireEvent.press(screen.getByTestId('onboarding-place-submit'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.stringContaining('ユトレヒト'), { place: true }));
        await screen.findByTestId('onboarding-facts-topics');
        await fireEvent.press(screen.getByTestId('onboarding-topics-done'));
        await screen.findByTestId('onboarding-facts-more');
    });
});
