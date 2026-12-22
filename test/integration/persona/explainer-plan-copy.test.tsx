import { renderHook } from '@testing-library/react-native';
import { buildExplainerPlanCopy, currentExplainerPlanCopy } from '@/lib/config/explainer-plan-copy';
import { PLAN_NAMES } from '@/lib/config/plan-names';
import { useShowChatGroup } from '@/components/custom/mera-protocol/use-show-chat-group';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { handleExplainMera } from '@/lib/chat-tools/tool-handlers';

const NOW = Date.parse('2026-12-20T00:00:00Z');
const base = { trialOffer: null, trialEndsAt: null, meraAi: 'on' as const, now: NOW };

describe('explainer plan copy', () => {
  it('names the plans Free, Individual and Professional', () => {
    expect(PLAN_NAMES).toEqual({ free: 'Free', individual: 'Individual', professional: 'Professional' });
    expect(buildExplainerPlanCopy(base).planNames).toEqual({ individual: 'Individual', professional: 'Professional' });
  });

  it('says nothing about Free or an offer while the server enforces nothing', () => {
    const c = buildExplainerPlanCopy(base);
    expect(c.freeKeeps).toBeUndefined();
    expect(c.offer).toBeUndefined();
  });

  it('says what Free keeps once the server reports an offer, and the offer while eligible', () => {
    const c = buildExplainerPlanCopy({ ...base, trialOffer: { eligible: true, days: 30, endsAt: null } });
    expect(c.freeKeeps).toMatch(/following stories/);
    expect(c.offer).toBe('Mera AI access can be tried free for 30 days, with no payment details');
  });

  it('says nothing about a free period to a reader who cannot have one', () => {
    const c = buildExplainerPlanCopy({ ...base, meraAi: 'off', trialOffer: { eligible: false, days: 30, endsAt: null } });
    expect(c.offer).toBeUndefined();
    expect(c.freeKeeps).not.toMatch(/30|free for|tried/);
  });

  it('says when the free period ends while it runs, and nothing once it has', () => {
    const live = buildExplainerPlanCopy({ ...base, trialOffer: { eligible: false, days: 30, endsAt: '2027-01-18T10:00:00Z' }, trialEndsAt: '2027-01-18T10:00:00Z' });
    expect(live.offer).toBe('This account has free Mera AI access until 2027-01-18');
    const over = buildExplainerPlanCopy({ ...base, meraAi: 'off', trialOffer: { eligible: false, days: 30, endsAt: '2026-12-01T10:00:00Z' }, trialEndsAt: '2026-12-01T10:00:00Z' });
    expect(over.offer).toBeUndefined();
    expect(over.freeKeeps).toMatch(/following stories/);
  });

  it('never lets the words trial or tier into a sentence', () => {
    const c = buildExplainerPlanCopy({ ...base, trialOffer: { eligible: true, days: 30, endsAt: null } });
    expect(`${c.freeKeeps} ${c.offer}`).not.toMatch(/trial|tier/i);
  });

  it('reaches the model through explain_mera with no token left behind', async () => {
    useSubscriptionStore.setState({ trialOffer: { eligible: true, days: 30, endsAt: null }, trialEndsAt: null });
    expect(currentExplainerPlanCopy().freeKeeps).toBeDefined();
    const out = (await handleExplainMera({ topics: ['plans_and_limits'] })) as { sections: { text: string }[] };
    const text = out.sections[0].text;
    expect(text).not.toContain('{{');
    expect(text).toContain('free for 30 days');
    useSubscriptionStore.setState({ trialOffer: null });
  });
});

describe('Mera Protocol chat group', () => {
  it('is hidden for Free and shown otherwise', async () => {
    useSubscriptionStore.setState({ serverTier: 'none', lastKnownTier: 'none', tier: null, trialEndsAt: null });
    expect((await renderHook(() => useShowChatGroup())).result.current).toBe(false);
    useSubscriptionStore.setState({ serverTier: 'individual' });
    expect((await renderHook(() => useShowChatGroup())).result.current).toBe(true);
    useSubscriptionStore.setState({ serverTier: null, lastKnownTier: null });
    expect((await renderHook(() => useShowChatGroup())).result.current).toBe(true); // unknown never hides
  });
});
