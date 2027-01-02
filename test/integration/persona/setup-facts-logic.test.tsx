// Setup's facts sheet without the sheet: how Mera's readings become a save, the home fact written one call
// at a time, and the "Did you mean" box. The model call is
// faked at flow/deps; the database, the home writer and its commit are real.
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { useFactReadings, factCommit, suggestionOf } from '@/components/custom/onboarding/flow/use-fact-readings';
import DidYouMean from '@/components/custom/onboarding/parts/DidYouMean';
import SetupFacts from '@/components/custom/onboarding/steps/SetupFacts';
import { FactChoiceCard } from '@/components/custom/floating-chat/FactChoiceCard';
import { upsertLocation } from '@/lib/database/services/location-service';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import logger from '@/lib/logger';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { ensureCountryFact, inHomeQueue } from '@/lib/subscription/ensure-country-fact';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text, textLanguage, maxFontSizeMultiplier }: { text: string; textLanguage?: string; maxFontSizeMultiplier?: number }) => <Text testID={`translated:${textLanguage}`} maxFontSizeMultiplier={maxFontSizeMultiplier}>{text}</Text> };
});
const mockClean = jest.fn(async (_input?: unknown): Promise<unknown> => null);
const mockState = { reach: 'cloud' };
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: (input: unknown) => mockClean(input),
    useOnboardingModelReach: () => mockState.reach,
}));
// Topics and places of a saved fact are other suites' subject.
jest.mock('@/lib/chat-tools/tool-handlers', () => ({
    ...jest.requireActual('@/lib/chat-tools/tool-handlers'),
    triggerTopicGeneration: jest.fn(),
}));
jest.mock('@/lib/database/services/geo-derivation-service', () => ({
    ...jest.requireActual('@/lib/database/services/geo-derivation-service'),
    runGeoDerivationSweep: jest.fn(async () => undefined),
}));
const mockFailHome = jest.fn(() => false);
jest.mock('@/lib/onboarding-data/answers', () => {
    const actual = jest.requireActual('@/lib/onboarding-data/answers');
    return {
        ...actual,
        saveCountryFact: (code?: string, previous?: string | null) =>
            mockFailHome() ? Promise.reject(new Error('write failed')) : actual.saveCountryFact(code, previous),
    };
});

const HOME = { id: 'home', statement: countryFactStatement('NL')!, attribute: CANONICAL_LOCATION_KEY };

async function readingsOf(text: string, versions: unknown, facts: (typeof HOME)[] = []) {
    mockClean.mockResolvedValue(versions);
    const hook = await renderHook(() => useFactReadings({ text, asking: true, now: text, country: 'NL', facts }));
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    // The call starts on a timer, so "not loading" can still be before it.
    if (versions && mockState.reach !== 'none') await waitFor(() => expect(hook.result.current.readings.length).toBeGreaterThan(0));
    return hook.result.current;
}

beforeAll(initI18nEn);
beforeEach(() => {
    mockClean.mockReset().mockResolvedValue(null);
    mockState.reach = 'cloud';
    mockFailHome.mockReset().mockReturnValue(false);
});

describe('the country the model is given', () => {
    const asked = () => (mockClean.mock.calls.at(-1)![0] as { country: unknown }).country;
    const reading = [{ statement: 'Keeps bees', skillId: 'topics/hobby' }];

    it('is the news country, marked as news only, when there is no home', async () => {
        await upsertLocation({ countryCode: 'NL', role: 'news', provenance: 'user' });
        await readingsOf('i do bees', reading);
        expect(asked()).toEqual({ code: 'NL', name: 'Netherlands', newsOnly: true });
    });

    it('is the home country when there is one, whatever news was asked for', async () => {
        await upsertLocation({ countryCode: 'DE', role: 'home', provenance: 'user' });
        await readingsOf('i do bees', reading);
        expect(asked()).toEqual({ code: 'DE', name: 'Germany' });
    });
});

describe('what a sentence saves', () => {
    it('a clear reading gives no suggestion and saves the reading marked same, first or not', async () => {
        const r = await readingsOf('i keep bees', [{ statement: 'Has a beekeeping job' }, { statement: 'Keeps bees', same: true, skillId: 'topics/hobby' }]);
        expect(r.clear).toBe(true);
        expect(suggestionOf(r)).toBeNull();
        expect(r.saveAs).toBe('Keeps bees');
        expect(factCommit(r, r.saveAs)).toEqual({ statement: 'Keeps bees', skillId: 'topics/hobby' });
    });

    it('a different reading is suggested, and Keep mine saves the words', async () => {
        const r = await readingsOf('i do bees', [{ statement: 'Keeps bees', skillId: 'topics/hobby' }]);
        expect(suggestionOf(r)).toBe('Keeps bees');
        expect(r.saveAs).toBe('I do bees');
        expect(factCommit(r, r.saveAs)).toEqual({ statement: 'I do bees' });
        expect(factCommit(r, 'Keeps bees')).toEqual({ statement: 'Keeps bees', skillId: 'topics/hobby' });
    });

    it('no reading, or Mera out of reach, gives the words', async () => {
        for (const reach of ['cloud', 'none']) {
            mockState.reach = reach;
            const r = await readingsOf('i keep bees', null);
            expect(suggestionOf(r)).toBeNull();
            expect(r.saveAs).toBe('I keep bees');
            expect(factCommit(r, r.saveAs)).toEqual({ statement: 'I keep bees' });
        }
    });

    it("a home over the country's own replaces it, with the home key", async () => {
        const r = await readingsOf('i live in Alphaville', [{ statement: 'Lives in Alphaville', same: true, skillId: 'topics/residence' }], [HOME]);
        expect(factCommit(r, r.saveAs)).toEqual({
            statement: 'Lives in Alphaville',
            skillId: 'topics/residence',
            questionnaire: { attribute: CANONICAL_LOCATION_KEY },
            replaces: 'home',
        });
    });

    it("a relative's home carries no home key and replaces nothing", async () => {
        const r = await readingsOf('my son lives in Alphaville', [{ statement: 'Son lives in Alphaville', same: true, skillId: 'topics/family' }], [HOME]);
        expect(factCommit(r, r.saveAs)).toEqual({ statement: 'Son lives in Alphaville', skillId: 'topics/family' });
    });

    it('two facts in one text: nothing is suggested, and the whole sentence is what is saved', async () => {
        const r = await readingsOf('i keep bees and i row', [{ statement: 'Keeps bees', same: true }, { statement: 'Rows', part: 1 }]);
        expect(suggestionOf(r)).toBeNull();
        expect(r.saveAs).toBe('I keep bees and i row');
    });

    it('a home beside another fact is not saved as the home', async () => {
        const r = await readingsOf('i live in Alphaville and i row', [{ statement: 'Lives in Alphaville', skillId: 'topics/residence' }, { statement: 'Rows', part: 1 }], [HOME]);
        expect(factCommit(r, r.saveAs)).toEqual({ statement: 'I live in Alphaville and i row' });
    });

    it('two homes in one sentence replace nothing', async () => {
        const home = (statement: string, part?: number) => ({ statement, part, skillId: 'topics/residence' });
        const r = await readingsOf('i live in Alphaville and Betatown', [home('Lives in Alphaville'), home('Lives in Betatown', 1)], [HOME]);
        expect(factCommit(r, r.saveAs)).toEqual({ statement: 'I live in Alphaville and Betatown' });
    });
});

describe('the home fact', () => {
    // An older build's "I live in" answer.
    const olderHome = (countryCode: string) => upsertLocation({ countryCode, role: 'home' });
    const homes = async () => (await getFacts()).filter((f) => f.questionnaireAttribute === CANONICAL_LOCATION_KEY).map((f) => f.statement);

    it('two calls at once write one home', async () => {
        await olderHome('NL');
        await Promise.all([ensureCountryFact(), ensureCountryFact()]);
        expect(await homes()).toEqual([countryFactStatement('NL')]);
    });

    it('a failed call does not block the next', async () => {
        await olderHome('NL');
        mockFailHome.mockReturnValueOnce(true);
        const first = ensureCountryFact();
        const second = ensureCountryFact();
        await expect(first).rejects.toThrow('write failed');
        await second;
        expect(await homes()).toEqual([countryFactStatement('NL')]);
    });

    it("the facts page's save takes the same turn", async () => {
        await olderHome('NL');
        const own = inHomeQueue(() => addFact('Lives in Alphaville', {}, { attribute: CANONICAL_LOCATION_KEY }));
        await Promise.all([own, ensureCountryFact()]);
        expect(await homes()).toEqual(['Lives in Alphaville']);
    });

    it('a write that never settles is waited for only so long', async () => {
        await olderHome('NL');
        void inHomeQueue(() => new Promise<void>(() => undefined));
        await ensureCountryFact();
        expect(await homes()).toEqual([countryFactStatement('NL')]);
    }, 15_000);

    it('a home on file stays; a news country or no country writes nothing', async () => {
        await ensureCountryFact();
        await saveOnboardingCountry('DE');
        await ensureCountryFact();
        expect(await getFacts()).toEqual([]);
        await olderHome('NL');
        await addFact('Lives in Alphaville', {}, { attribute: CANONICAL_LOCATION_KEY });
        await ensureCountryFact();
        expect(await homes()).toEqual(['Lives in Alphaville']);
    });
});

it('no typed words reach a log', async () => {
    const spies = (['debug', 'info', 'warn', 'error', 'captureException', 'captureMessage'] as const).map((m) => jest.spyOn(logger, m));
    mockClean.mockRejectedValue(new Error('down'));
    const hook = await renderHook(() => useFactReadings({ text: 'i keep bees', asking: true, now: 'i keep bees', country: 'NL', facts: [] }));
    await waitFor(() => expect(mockClean).toHaveBeenCalled());
    factCommit(hook.result.current, hook.result.current.saveAs);
    expect(JSON.stringify(spies.flatMap((s) => s.mock.calls))).not.toContain('bees');
});

it('the box shows the suggestion as English text, takes focus, and answers both buttons', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    const keep = jest.fn();
    const use = jest.fn();
    await render(<DidYouMean suggestion="Keeps bees" onKeep={keep} onUse={use} />);
    expect(screen.getByTestId('setup-fact-suggestion')).toBeTruthy();
    expect(screen.getByText('Did you mean')).toBeTruthy();
    expect(screen.getByTestId('translated:en').props.children).toBe('Keeps bees');
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    for (const words of ['Did you mean', 'Keeps bees', 'Keep mine', 'Use this'])
        expect(screen.getByText(words).props.maxFontSizeMultiplier).toBe(1.4);
    await fireEvent.press(screen.getByTestId('setup-fact-suggestion-keep'));
    await fireEvent.press(screen.getByTestId('setup-fact-suggestion-use'));
    expect(keep).toHaveBeenCalledTimes(1);
    expect(use).toHaveBeenCalledTimes(1);
});

const onFile = async () => (await getFacts()).map((f) => [f.statement, f.questionnaireAttribute || null]).sort();
const olderHomeFact = (statement = countryFactStatement('NL')!) => addFact(statement, {}, { attribute: CANONICAL_LOCATION_KEY });
const buttons = () => screen.getAllByTestId(/^fact-choice-(add|keep-both|dismiss)-0$/).map((n) => n.props.testID);

describe("the profile question's home", () => {
    const onDone = jest.fn();
    const counts = { country: 'NL', follows: 0, facts: 0, sources: 0 };
    afterEach(() => {
        endSetup();
        onDone.mockReset();
    });

    /** A home typed at the question. Without a reading, Mera never answers. */
    async function type(again: boolean, reading = true) {
        endSetup();
        beginSetup('u1', again);
        if (reading) mockClean.mockResolvedValue([{ statement: 'Lives in Betatown', same: true, skillId: 'topics/residence' }]);
        else mockClean.mockImplementation(() => new Promise(() => undefined));
        const view = await render(<SetupFacts counts={counts} onDone={onDone} />);
        await fireEvent.changeText(await screen.findByTestId('setup-facts-field-input'), 'I live in Betatown');
        await fireEvent.press(screen.getByTestId('setup-facts-field-check'));
        return view;
    }

    it("a returning reader is asked even about the country's own home, and Keep both comes first", async () => {
        await olderHomeFact();
        await type(true);
        await screen.findByTestId('fact-choice-keep-both-0', undefined, { timeout: 8000 });
        expect(buttons()).toEqual(['fact-choice-keep-both-0', 'fact-choice-add-0', 'fact-choice-dismiss-0']);
        expect(await onFile()).toEqual([[countryFactStatement('NL'), CANONICAL_LOCATION_KEY]]);
        await fireEvent.press(screen.getByTestId('fact-choice-keep-both-0'));
        await waitFor(() => expect(onDone).toHaveBeenCalled());
        expect(await onFile()).toEqual([
            [countryFactStatement('NL'), CANONICAL_LOCATION_KEY],
            ['Lives in Betatown', CANONICAL_LOCATION_KEY],
        ].sort());
    });

    it('a returning reader keeps the home on file when Mera reads two facts and the words are the first', async () => {
        await olderHomeFact('Lives in Alphaville');
        beginSetup('u1', true);
        mockClean.mockResolvedValue([
            { statement: 'Lives in Betatown', skillId: 'topics/residence' },
            { statement: 'Keeps bees', skillId: 'topics/hobby', part: 1 },
        ]);
        await render(<SetupFacts counts={counts} onDone={onDone} />);
        await fireEvent.changeText(await screen.findByTestId('setup-facts-field-input'), 'Lives in Betatown');
        await fireEvent.press(screen.getByTestId('setup-facts-field-check'));
        await waitFor(() => expect(onDone).toHaveBeenCalled(), { timeout: 8000 });
        expect((await onFile()).map(([statement]) => statement)).toContain('Lives in Alphaville');
    });

    it("in a first run the country's own home is replaced unasked", async () => {
        await olderHomeFact();
        await type(false);
        await waitFor(() => expect(onDone).toHaveBeenCalled(), { timeout: 8000 });
        expect(await onFile()).toEqual([['Lives in Betatown', CANONICAL_LOCATION_KEY]]);
    });

    it('in a first run an older home asks as the chat does, Keep both second', async () => {
        await olderHomeFact('Lives in Alphaville');
        await type(false);
        await screen.findByTestId('fact-choice-keep-both-0', undefined, { timeout: 8000 });
        expect(buttons()).toEqual(['fact-choice-add-0', 'fact-choice-keep-both-0', 'fact-choice-dismiss-0']);
    });

    it.each([
        [true, 2],
        [false, 1],
    ])("a country home written while the save waits its turn: returning %s leaves %i facts", async (again, count) => {
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        void inHomeQueue(async () => {
            await held;
            await olderHomeFact();
        });
        await type(again);
        await act(() => new Promise<void>((r) => setTimeout(r, 300)));
        await act(async () => release());
        await waitFor(() => expect(onDone).toHaveBeenCalled(), { timeout: 8000 });
        expect(await onFile()).toHaveLength(count);
    });

    it.each([
        [true, [[countryFactStatement('NL'), CANONICAL_LOCATION_KEY], ['I live in Betatown', null]]],
        [false, [['I live in Betatown', CANONICAL_LOCATION_KEY]]],
    ])('closed while Mera reads: returning %s', async (again, left) => {
        await olderHomeFact();
        const view = await type(again, false);
        await screen.findByTestId('setup-facts-waiting');
        await view.unmount();
        // As setup's x does, before the queued write has its turn.
        endSetup();
        await waitFor(async () => expect(await onFile()).toEqual([...left].sort()), { timeout: 3000 });
    });
});

it('outside a returning setup the fact card keeps its order', async () => {
    const { id } = await olderHomeFact('Lives in Alphaville');
    const card = (keepBothFirst?: boolean) => (
        <FactChoiceCard groupIndex={0} options={['Lives in Betatown']} questionnaireAttribute={CANONICAL_LOCATION_KEY} replacesFactId={id} onResolved={jest.fn()} keepBothFirst={keepBothFirst} />
    );
    const view = await render(card());
    await screen.findByTestId('fact-choice-keep-both-0');
    expect(buttons()).toEqual(['fact-choice-add-0', 'fact-choice-keep-both-0', 'fact-choice-dismiss-0']);
    await view.rerender(card(true));
    expect(buttons()).toEqual(['fact-choice-keep-both-0', 'fact-choice-add-0', 'fact-choice-dismiss-0']);
});
