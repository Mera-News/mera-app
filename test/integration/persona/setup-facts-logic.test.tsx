// Setup's facts page without the page: how Mera's readings become a save, the home fact written one call
// at a time, the settings row that remembers the open fact, and the "Did you mean" box. The model call is
// faked at flow/deps; the database, the home writer and its commit are real.
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { useFactReadings, factCommit, suggestionOf } from '@/components/custom/onboarding/flow/use-fact-readings';
import { clearSetupFacts, readSetupFacts, writeSetupFacts, type SetupFactsRow } from '@/components/custom/onboarding/flow/setup-facts-row';
import DidYouMean from '@/components/custom/onboarding/parts/DidYouMean';
import { upsertLocation } from '@/lib/database/services/location-service';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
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

describe('the row for the open fact', () => {
    const row: SetupFactsRow = {
        homeShown: true,
        open: { id: 'fact-1', stage: 'news', created: true, words: 'i keep bees', skillId: 'topics/hobby', home: { statement: 'Lives in Netherlands', attribute: CANONICAL_LOCATION_KEY } },
    };
    const empty = { homeShown: false, open: null };

    it('reads back what was written, and clears', async () => {
        expect(await readSetupFacts()).toEqual(empty);
        await writeSetupFacts(row);
        expect(await readSetupFacts()).toEqual(row);
        await clearSetupFacts();
        expect(await readSetupFacts()).toEqual(empty);
    });

    it('a bad row reads as empty', async () => {
        for (const bad of ['{i keep bees', 'null', '[]', '{"homeShown":true}', '{"homeShown":true,"open":{"id":"a","stage":"x"}}']) {
            await setSetting('onboarding_facts', bad);
            expect(await readSetupFacts()).toEqual(empty);
        }
    });
});

it('no typed words reach a log', async () => {
    const spies = (['debug', 'info', 'warn', 'error', 'captureException', 'captureMessage'] as const).map((m) => jest.spyOn(logger, m));
    mockClean.mockRejectedValue(new Error('down'));
    const hook = await renderHook(() => useFactReadings({ text: 'i keep bees', asking: true, now: 'i keep bees', country: 'NL', facts: [] }));
    await waitFor(() => expect(mockClean).toHaveBeenCalled());
    factCommit(hook.result.current, hook.result.current.saveAs);
    await setSetting('onboarding_facts', '{i keep bees');
    await readSetupFacts();
    const write = jest.spyOn(require('@/lib/database/index').default, 'write').mockRejectedValue(new Error('i keep bees'));
    await writeSetupFacts({ homeShown: true, open: { id: 'a', stage: 'topics', created: true, words: 'i keep bees', home: null } });
    await clearSetupFacts();
    write.mockRestore();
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
