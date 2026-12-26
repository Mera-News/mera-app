// Onboarding answers and progress at their seam: the real fact, location, topic, tracked-story,
// publication-preference and settings services on the in-memory database. Faked: the scheduler's
// trigger (no feed sync runs) and the geo sweep (its model call), both at their module edge.
import { firstValueFrom } from 'rxjs';
import database from '@/lib/database';
import type LocationModel from '@/lib/database/models/Location';

import { addFact, getFacts } from '@/lib/database/services/fact-service';
import * as geo from '@/lib/database/services/geo-derivation-service';
import { getAll as getAllLocations, upsertLocation } from '@/lib/database/services/location-service';
import { upsertPreference } from '@/lib/database/services/publication-preference-service';
import { getActive as getActiveTopics } from '@/lib/database/services/topic-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { followOnboardingStory, saveCountryFact, saveOnboardingCountry, saveOnboardingFact, unfollowOnboardingStory } from '@/lib/onboarding-data/answers';
import { releaseCountryRow, __resetOnboardingBackgroundForTests } from '@/lib/onboarding-data/background';
import {
    clearOnboardingStep,
    isCountryRow,
    observeOnboardingCounts,
    readOnboardingStep,
    writeOnboardingStep,
} from '@/lib/onboarding-data/progress';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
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

const countryRows = async () => (await getAllLocations()).filter(isCountryRow);

/** A residence row the way builds before country-only places wrote it: a city, role home, linked to its fact. */
const olderResidenceRow = (countryCode: string, city: string, sourceFactId: string) =>
    database.write(() =>
        database.get<LocationModel>('locations').create((l) => {
            l.city = city;
            l.region = null;
            l.countryCode = countryCode;
            l.role = 'home';
            l.weight = 1;
            l.validUntil = null;
            l.pinnedForWeather = false;
            l.provenance = 'llm';
            l.sourceFactId = sourceFactId;
            l.createdAt = new Date();
            l.updatedAt = new Date();
        }),
    );
/** The city-less row an older build's setup wrote: the reader's own country. */
const olderCountryRow = (countryCode: string) => upsertLocation({ countryCode, provenance: 'user' });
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
        expect((await counts()).country).toBe('PT');
        // No persona yet: the sync is owed, not dropped (background.test covers it running).
        expect(trigger).not.toHaveBeenCalled();
    });

    it('writes the location row only; the keyed home fact is saveCountryFact, replaced on a change', async () => {
        await saveOnboardingCountry('nl');
        await saveOnboardingCountry('NL'); // the same country writes nothing new
        const homes = async () => (await getFacts()).map((f) => [f.statement, f.questionnaireAttribute ?? null]);
        expect(await homes()).toEqual([]);

        await saveCountryFact(); // a country picked for news is not a home
        expect(await homes()).toEqual([]);

        await olderCountryRow('NL');
        await saveCountryFact(); // reads the reader's own country row
        await saveCountryFact();
        expect(await homes()).toEqual([['Lives in the Netherlands', CANONICAL_LOCATION_KEY]]);

        await saveOnboardingCountry('pt');
        await saveCountryFact('pt', 'nl');
        expect(await homes()).toEqual([['Lives in Portugal', CANONICAL_LOCATION_KEY]]); // replaced, never a second home
        expect((await counts()).facts).toBe(0);

        await saveOnboardingFact('Commutes to Zuidas by bike');
        expect((await counts()).facts).toBe(1);
    });

    it('adds no country fact over a home the reader already gave', async () => {
        await addFact('Lives in Manhattan', undefined, { attribute: CANONICAL_LOCATION_KEY });
        await saveOnboardingCountry('us');
        await saveCountryFact('us');
        expect((await getFacts()).map((f) => f.statement)).toEqual(['Lives in Manhattan']);
        expect((await counts()).facts).toBe(1);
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

    it('stamps the label with the app language it was written in', async () => {
        useAppLanguageStore.setState({ appLanguage: 'hi' });
        try {
            expect(await followOnboardingStory({ label: 'असम की बाढ़', searchText: 'Assam floods' })).toBe('followed');
            const [story] = await firstValueFrom(observeActiveStories());
            expect([story.llmHeadline, story.labelLanguage]).toEqual(['असम की बाढ़', 'hi']);
        } finally {
            useAppLanguageStore.setState({ appLanguage: 'en' });
        }
    });
});

describe('facts', () => {
    it('saves a fact as written with its skill, never refused, and counts it', async () => {
        await saveOnboardingFact('Commutes to Zuidas by bike', { skillId: 'topics/commute' });
        await saveOnboardingFact('Commutes to Zuidas by bike'); // a double tap mints nothing
        expect((await getFacts()).map((f) => [f.statement, f.questionnaireAttribute ?? null])).toEqual([
            ['Commutes to Zuidas by bike', null],
        ]);
        expect((await counts()).facts).toBe(1);
    });
});

describe('releasing the country row', () => {
    it('stays when the residence fact’s place lands in the same country: it dedupes onto the row, unlinked', async () => {
        await olderCountryRow('NL');
        const fact = await addFact('Lives in Nieuw-West, Amsterdam', undefined, { attribute: CANONICAL_LOCATION_KEY });
        await upsertLocation({ countryCode: 'NL', provenance: 'llm', sourceFactId: fact.id });
        expect(await releaseCountryRow()).toBe(0);
        const rows = await countryRows();
        expect(rows.map((r) => [r.countryCode, r.sourceFactId])).toEqual([['NL', null]]);
        expect((await counts()).country).toBe('NL');
    });

    it('goes once an older build gave the residence fact its own city row in that country', async () => {
        await olderCountryRow('NL');
        const fact = await addFact('Lives in Nieuw-West, Amsterdam', undefined, { attribute: CANONICAL_LOCATION_KEY });
        expect(await releaseCountryRow()).toBe(0); // no place row yet

        await olderResidenceRow('NL', 'Amsterdam', fact.id);
        expect(await releaseCountryRow()).toBe(1);
        expect(await countryRows()).toEqual([]);
        expect((await getAllLocations()).map((l) => [l.countryCode, l.city])).toEqual([['NL', 'Amsterdam']]);
        expect((await counts()).country).toBe('NL'); // from the residence fact's row now
    });

    it('stays when the place row is in another country', async () => {
        await olderCountryRow('NL');
        const fact = await addFact('Lives in Lisbon', undefined, { attribute: CANONICAL_LOCATION_KEY });
        await upsertLocation({ countryCode: 'PT', provenance: 'llm', sourceFactId: fact.id });
        expect(await releaseCountryRow()).toBe(0);
        expect(await countryRows()).toHaveLength(1); // the country step's row stays
        expect((await counts()).country).toBe('PT'); // the residence fact names the own country
    });
});

describe('sources count', () => {
    it('counts preferred publications only, never a muted one', async () => {
        await upsertPreference({ publicationName: 'NRC', weight: 0.5 });
        await upsertPreference({ publicationName: 'De Telegraaf', weight: -1 });
        expect((await counts()).sources).toBe(1);
    });
});
