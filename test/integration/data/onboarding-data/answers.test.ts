// Onboarding answers and progress at their seam: the real fact, location, topic, tracked-story,
// publication-preference and settings services on the in-memory database. Faked: the scheduler's
// trigger (no feed sync runs) and the geo sweep (its model call), both at their module edge.
import { firstValueFrom } from 'rxjs';

import { addFact, getFacts } from '@/lib/database/services/fact-service';
import * as geo from '@/lib/database/services/geo-derivation-service';
import { getAll as getAllLocations, upsertLocation } from '@/lib/database/services/location-service';
import { upsertPreference } from '@/lib/database/services/publication-preference-service';
import { getActive as getActiveTopics } from '@/lib/database/services/topic-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { followOnboardingStory, saveOnboardingCountry, saveOnboardingFact, unfollowOnboardingStory } from '@/lib/onboarding-data/answers';
import { releaseCountryRow, __resetOnboardingBackgroundForTests } from '@/lib/onboarding-data/background';
import {
    clearOnboardingStep,
    observeOnboardingCounts,
    readOnboardingStep,
    writeOnboardingStep,
} from '@/lib/onboarding-data/progress';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

const STEPS = ['country', 'follow', 'facts'] as const;
const isStep = (v: string): v is (typeof STEPS)[number] => (STEPS as readonly string[]).includes(v);

let trigger: jest.SpyInstance;
beforeEach(() => {
    quietLogger();
    __resetOnboardingBackgroundForTests();
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('started' as never);
    jest.spyOn(geo, 'runGeoDerivationSweep').mockResolvedValue({ ran: false } as never);
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
});

const countryRows = async () => (await getAllLocations()).filter((l) => l.role === 'home' && !l.city);
const counts = () => firstValueFrom(observeOnboardingCounts());

describe('the step row', () => {
    it('round-trips, reads a step the flow does not know as absent, and clears', async () => {
        expect(await readOnboardingStep(isStep)).toBeNull();
        await writeOnboardingStep('follow');
        expect(await readOnboardingStep(isStep)).toBe('follow');
        await writeOnboardingStep('welcome-from-a-newer-build');
        expect(await readOnboardingStep(isStep)).toBeNull();
        await clearOnboardingStep();
        expect(await readOnboardingStep(isStep)).toBeNull();
    });
});

describe('country', () => {
    it('writes one city-less home row, replaces it on a change, and asks for a sync each time', async () => {
        await saveOnboardingCountry('nl');
        await saveOnboardingCountry('NL');
        expect((await countryRows()).map((r) => r.countryCode)).toEqual(['NL']);

        await saveOnboardingCountry('pt');
        expect((await countryRows()).map((r) => r.countryCode)).toEqual(['PT']);
        expect(await getFacts()).toEqual([]); // the country is never a fact
        expect((await counts()).country).toBe('PT');
        // No persona yet: the sync is owed, not dropped (background.test covers it running).
        expect(trigger).not.toHaveBeenCalled();
    });
});

describe('follow', () => {
    it('follows from text once, and the chip removal unfollows and retires the topic', async () => {
        expect(await followOnboardingStory({ label: 'Dutch election', searchText: 'Dutch general election' })).toBe('followed');
        expect(await followOnboardingStory({ label: 'Again', searchText: 'dutch general election ' })).toBe('already');
        expect((await counts()).follows).toBe(1);
        expect((await getActiveTopics()).map((t) => t.text)).toEqual(['Dutch general election']);

        expect(await unfollowOnboardingStory('Dutch general election')).toBe(true);
        expect((await counts()).follows).toBe(0);
        expect(await getActiveTopics()).toEqual([]);
    });
});

describe('facts', () => {
    it('saves the place fact under the residence key, replacing an earlier residence fact', async () => {
        await addFact('Lives in the Netherlands', undefined, { attribute: CANONICAL_LOCATION_KEY });
        const { factId } = await saveOnboardingFact('Lives in Nieuw-West, Amsterdam', { place: true });
        const facts = await getFacts();
        expect(facts.map((f) => [f.id === factId, f.statement, f.questionnaireAttribute])).toEqual([
            [true, 'Lives in Nieuw-West, Amsterdam', CANONICAL_LOCATION_KEY],
        ]);
        expect(geo.runGeoDerivationSweep).toHaveBeenCalled();
    });

    it('saves any other fact as written, never refused, and counts it', async () => {
        await saveOnboardingFact('Commutes to Zuidas by bike');
        await saveOnboardingFact('Commutes to Zuidas by bike'); // a double tap mints nothing
        expect((await getFacts()).map((f) => [f.statement, f.questionnaireAttribute ?? null])).toEqual([
            ['Commutes to Zuidas by bike', null],
        ]);
        expect((await counts()).facts).toBe(1);
    });
});

describe('releasing the country row', () => {
    it('goes once the residence fact has its own home row in that country', async () => {
        await saveOnboardingCountry('NL');
        const { factId } = await saveOnboardingFact('Lives in Nieuw-West, Amsterdam', { place: true });
        expect(await releaseCountryRow()).toBe(0); // no place row yet

        await upsertLocation({ city: 'Amsterdam', countryCode: 'NL', role: 'home', provenance: 'llm', sourceFactId: factId });
        expect(await releaseCountryRow()).toBe(1);
        expect(await countryRows()).toEqual([]);
        expect((await counts()).country).toBe('NL'); // from the place row now
    });

    it('stays when the place row is in another country', async () => {
        await saveOnboardingCountry('NL');
        const { factId } = await saveOnboardingFact('Lives in Lisbon', { place: true });
        await upsertLocation({ city: 'Lisbon', countryCode: 'PT', role: 'home', provenance: 'llm', sourceFactId: factId });
        expect(await releaseCountryRow()).toBe(0);
        expect((await counts()).country).toBe('NL'); // the country step's row wins
    });

    it('runs by itself after the place fact once its sweep settles', async () => {
        await saveOnboardingCountry('NL');
        jest.mocked(geo.runGeoDerivationSweep).mockImplementation(async () => {
            const [fact] = await getFacts();
            await upsertLocation({ city: 'Amsterdam', countryCode: 'NL', role: 'home', provenance: 'llm', sourceFactId: fact.id });
            return { ran: true } as never;
        });
        await saveOnboardingFact('Lives in Amsterdam', { place: true });
        for (let i = 0; i < 20 && (await countryRows()).length > 0; i++) await new Promise((r) => setTimeout(r, 10));
        expect(await countryRows()).toEqual([]);
    });
});

describe('sources count', () => {
    it('counts preferred publications only, never a muted one', async () => {
        await upsertPreference({ publicationName: 'NRC', weight: 0.5 });
        await upsertPreference({ publicationName: 'De Telegraaf', weight: -1 });
        expect((await counts()).sources).toBe(1);
    });
});
