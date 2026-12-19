// The Settings plan card's state, pure. The row is `Free | Try free`, `Free | Subscribe`,
// `Individual | See plans` with the trial's end beneath, or `<paid plan> | See plans`.
import { planCardAction } from '@/components/custom/config-mera/plan-card';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const base = { loaded: true, paidTier: null, paid: false, trialEndsAt: null, trialOffer: null, now: NOW } as const;
const free = (eligible: boolean) => ({ ...base, trialOffer: { eligible, days: 30, endsAt: null } });

it('Free with a trial on offer: Try free', () => {
    expect(planCardAction(free(true))).toEqual({ plan: 'free', button: 'tryFree', trialEndsAt: null });
});

it('Free with the trial used: Subscribe', () => {
    expect(planCardAction(free(false))).toEqual({ plan: 'free', button: 'subscribe', trialEndsAt: null });
});

it('Free while the server offers nothing (enforcement off, old server): See plans', () => {
    expect(planCardAction(base)).toEqual({ plan: 'free', button: 'seePlans', trialEndsAt: null });
});

it('a running trial reads Individual, See plans, and the end date (the server answers individual for it)', () => {
    const ends = '2027-01-18T10:00:00Z';
    expect(planCardAction({ ...free(false), paidTier: 'individual', trialEndsAt: ends })).toEqual({ plan: 'individual', button: 'seePlans', trialEndsAt: ends });
});

it('an ended trial is Free again', () => {
    expect(planCardAction({ ...free(false), trialEndsAt: '2026-12-19T10:00:00Z' })).toEqual({ plan: 'free', button: 'subscribe', trialEndsAt: null });
});

it('a paid plan names itself with See plans, trial or not', () => {
    expect(planCardAction({ ...base, paidTier: 'professional', paid: true })).toEqual({ plan: 'professional', button: 'seePlans', trialEndsAt: null });
    expect(planCardAction({ ...base, paidTier: 'individual', paid: true, trialEndsAt: '2027-01-18T10:00:00Z' })).toEqual({ plan: 'individual', button: 'seePlans', trialEndsAt: null });
});

it('legacy Starter is Free (it never reads as a paid plan once enforced)', () => {
    expect(planCardAction({ ...free(false), paidTier: 'starter' })).toEqual({ plan: 'free', button: 'subscribe', trialEndsAt: null });
});

it('before the server answers it is unknown: See plans and no name', () => {
    expect(planCardAction({ ...base, loaded: false })).toEqual({ plan: null, button: 'seePlans', trialEndsAt: null });
});
