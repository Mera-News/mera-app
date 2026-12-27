// Setup's pure rules: the order of the questions, their dots, an older build's stored row, what counts as a
// place added, and what a wipe leaves of the store.
import { dotCount, dotNumber, nextStep, ONBOARDING_STEPS, previousStep, stepOfRow, type StepContext } from '@/components/custom/onboarding/flow/onboarding-step';
import { placesAdded } from '@/components/custom/setup/use-setup-added';
import { advanceSetup, beginSetup, continueSetup, endSetup, isSetupOn, setSetupHandlers, setSetupStep, setupUserId } from '@/lib/setup/setup-store';

const way = (c: StepContext) => {
    const out = ['live'];
    for (let step = nextStep('live', c); step; step = nextStep(step, c)) out.push(step);
    return out;
};

it('passes over Mera AI’s page and Profile for a reader who cannot have them', () => {
    expect(way({ trial: true, ai: true })).toEqual([...ONBOARDING_STEPS]);
    expect(way({ trial: false, ai: false })).toEqual(['live', 'trust', 'follow', 'notifications', 'ending']);
    expect(previousStep('notifications', { trial: false, ai: false })).toBe('follow');
    expect(previousStep('live', { trial: true, ai: true })).toBeNull();
});

it('shows five dots with Mera AI on, unread or on offer, else four, and none on the full pages', () => {
    expect([dotCount('live', 'on', false), dotCount('live', 'unknown', false), dotCount('live', 'off', true), dotCount('live', 'off', false)]).toEqual([5, 5, 5, 4]);
    expect([dotCount('facts', 'off', false), dotCount('notifications', 'off', true), dotCount('notifications', 'unknown', false)]).toEqual([5, 4, 5]);
    expect(ONBOARDING_STEPS.map((s) => dotNumber(s, 5))).toEqual([1, 2, 3, null, 4, 5, null]);
    expect(dotNumber('notifications', 4)).toBe(4);
});

it.each([
    ['world', 'live'], ['country', 'live'], ['sources', 'trust'], ['alsoRead', 'trust'], ['followIntro', 'follow'], ['follow2', 'follow'],
    ['explorePage', 'follow'], ['storiesPage', 'trial'], ['profilePage', 'notifications'], ['facts', 'facts'], ['constructor', 'live'], [null, 'live'],
])('a stored %s opens %s', (row, step) => {
    expect(stepOfRow(row)).toBe(step);
});

it('counts a place once: its town, not the country and region tabs the same pick made', () => {
    expect(placesAdded(['world', 'country:NL', 'place:NL|noord-holland|', 'place:NL|noord-holland|amsterdam', 'country:DE', 'pub:p1'])).toBe(2);
    expect(placesAdded(['world'])).toBe(0);
});

it('is off again after endSetup, and a late write leaves it off', () => {
    const handlers = { onContinue: jest.fn(), onAdvance: jest.fn() };
    beginSetup('user-1');
    setSetupHandlers(handlers);
    continueSetup();
    advanceSetup();
    expect([handlers.onContinue.mock.calls.length, handlers.onAdvance.mock.calls.length]).toEqual([1, 1]);
    endSetup();
    setSetupStep('trust');
    expect([isSetupOn(), setupUserId()]).toEqual([false, null]);
    setSetupHandlers(null);
});
