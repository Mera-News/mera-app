// Setup's pure rules: the order of the questions, their dots, an older build's stored row, what counts as a
// place added, and what a wipe leaves of the store.
import { dotCount, dotNumber, nextStep, ONBOARDING_STEPS, previousStep, stepOfRow, type StepContext } from '@/components/custom/onboarding/flow/onboarding-step';
import { placesAdded } from '@/components/custom/setup/use-setup-added';
import { beginSetup, continueSetup, endSetup, isSetupOn, setSetupHandlers, setSetupStep, setupUserId } from '@/lib/setup/setup-store';

const way = (c: StepContext) => {
    const out = ['live'];
    for (let step = nextStep('live', c); step; step = nextStep(step, c)) out.push(step);
    return out;
};

it('passes over Profile and the Feed for a reader who cannot have them, never Mera AI’s page', () => {
    expect(way({ ai: true, fact: true })).toEqual(['live', 'trust', 'follow', 'trial', 'facts', 'feed', 'notifications', 'ending']);
    expect(way({ ai: false, fact: true })).toEqual(['live', 'trust', 'follow', 'trial', 'notifications', 'ending']);
    expect(previousStep('notifications', { ai: false, fact: true })).toBe('trial');
    expect(previousStep('live', { ai: true, fact: true })).toBeNull();
});

it('shows the Feed only with a fact, on the way there and back', () => {
    const none = { ai: true, fact: false };
    const some = { ...none, fact: true };
    expect([nextStep('facts', none), previousStep('notifications', none)]).toEqual(['notifications', 'facts']);
    expect([nextStep('facts', some), previousStep('notifications', some), previousStep('feed', some)]).toEqual(['feed', 'feed', 'facts']);
});

it('passes over the reminder when it is already on', () => {
    const c = { ai: true, fact: true, reminded: true };
    expect([nextStep('feed', c), nextStep('facts', c)]).toEqual(['ending', 'feed']);
});

it('leaves the dot of a reminder already on out, but not while it shows', () => {
    expect([dotCount('live', 'on', false, true), dotCount('feed', 'on', false, true), dotCount('live', 'off', false, true)]).toEqual([5, 5, 3]);
    expect(ONBOARDING_STEPS.map((s) => dotNumber(s, 5)).slice(0, 6)).toEqual([1, 2, 3, null, 4, 5]);
    expect(dotCount('notifications', 'on', false, true)).toBe(6);
});

it('shows six dots with Mera AI on, unread or on offer, else four, and none on the full pages', () => {
    expect([dotCount('live', 'on', false), dotCount('live', 'unknown', false), dotCount('live', 'off', true), dotCount('live', 'off', false)]).toEqual([6, 6, 6, 4]);
    expect([dotCount('facts', 'off', false), dotCount('feed', 'off', false), dotCount('notifications', 'off', true), dotCount('notifications', 'unknown', false)]).toEqual([6, 6, 4, 6]);
    expect(ONBOARDING_STEPS.map((s) => dotNumber(s, 6))).toEqual([1, 2, 3, null, 4, 5, 6, null]);
    expect(dotNumber('notifications', 4)).toBe(4);
});

it.each([
    ['world', 'live'], ['country', 'live'], ['sources', 'trust'], ['alsoRead', 'trust'], ['followIntro', 'follow'], ['follow2', 'follow'],
    ['explorePage', 'follow'], ['storiesPage', 'trial'], ['profilePage', 'notifications'], ['facts', 'facts'], ['feed', 'feed'], ['constructor', 'live'], [null, 'live'],
])('a stored %s opens %s', (row, step) => {
    expect(stepOfRow(row)).toBe(step);
});

it('counts a place once: its town, not the country and region tabs the same pick made', () => {
    expect(placesAdded(['world', 'country:NL', 'place:NL|noord-holland|', 'place:NL|noord-holland|amsterdam', 'country:DE', 'pub:p1'])).toBe(2);
    expect(placesAdded(['world'])).toBe(0);
});

it('is off again after endSetup, and a late write leaves it off', () => {
    const handlers = { onContinue: jest.fn(), onBack: jest.fn() };
    beginSetup('user-1');
    setSetupHandlers(handlers);
    continueSetup();
    expect(handlers.onContinue).toHaveBeenCalledTimes(1);
    endSetup();
    setSetupStep('trust');
    expect([isSetupOn(), setupUserId()]).toEqual([false, null]);
    setSetupHandlers(null);
});
