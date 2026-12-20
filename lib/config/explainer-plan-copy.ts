import { PLAN_NAMES } from '@/lib/config/plan-names';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { getMeraAi, type MeraAi } from '@/lib/subscription/use-mera-ai';

// What the host tells the package's explainer about plans (PlatformHost.explainerPlanCopy).
// There is no server copy field, so the sentences are built from the billing data the app already
// gets: `trialOffer` is null while the server enforces nothing, which keeps Free and the offer out.
// The package puts the leading space and the full stop around each one. No "trial" or "tier" words.

interface Inputs {
  trialOffer: { eligible: boolean; days: number; endsAt: string | null } | null;
  trialEndsAt: string | null;
  meraAi: MeraAi;
  now: number;
}

export interface BuiltExplainerPlanCopy {
  planNames: { individual: string; professional: string };
  freeKeeps?: string;
  offer?: string;
}

const FREE_KEEPS =
  'Without Mera AI access, following stories, Explore, headlines, Search, saved articles, fact checks and news reminders stay free';

export function buildExplainerPlanCopy(i: Inputs): BuiltExplainerPlanCopy {
  const out: BuiltExplainerPlanCopy = {
    planNames: { individual: PLAN_NAMES.individual, professional: PLAN_NAMES.professional },
  };
  if (i.trialOffer || i.meraAi === 'off') out.freeKeeps = FREE_KEEPS;
  const ends = Date.parse(i.trialEndsAt ?? i.trialOffer?.endsAt ?? '');
  if (Number.isFinite(ends) && ends > i.now) {
    out.offer = `This account has free Mera AI access until ${new Date(ends).toISOString().slice(0, 10)}`;
  } else if (i.trialOffer?.eligible && i.trialOffer.days > 0) {
    out.offer = `Mera AI access can be tried free for ${i.trialOffer.days} days, with no payment details`;
  }
  return out;
}

/** Read at every answer, from the live stores. */
export function currentExplainerPlanCopy(): BuiltExplainerPlanCopy {
  const s = useSubscriptionStore.getState();
  return buildExplainerPlanCopy({ trialOffer: s.trialOffer, trialEndsAt: s.trialEndsAt, meraAi: getMeraAi(), now: Date.now() });
}
