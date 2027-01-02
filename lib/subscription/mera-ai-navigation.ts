// Where a Mera AI entry goes while Mera AI is off (Free). One place, so the Mera button, chat, Add a
// fact and the fact pages all route the same way:
//   - the trial is still on offer: the For You tab's Feed page, which is the locked screen with Try;
//   - the trial is used (or there is none): the RevenueCat paywall, through Manage plan (the single
//     door, see paywall-single-door.test).
// Switched off by the reader, it is the For You tab too: the switch is there.
// Page switches use the existing one-shot request in `navigate-to-page` (FeedPages' tab consumes it).

import { router } from 'expo-router';

import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import type { PageId } from '@/components/custom/nav/page-registry';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import { sideOfPage, usePageOrderStore } from '@/lib/navigation/page-order';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { startTrial, trialOnOffer, type TrialStartResult } from '@/lib/subscription/trial';
import { meraAiWithoutChoice, setMeraAiOff } from '@/lib/subscription/use-mera-ai';

export const PAYWALL_ROUTE = '/logged-in/preferences/manage-subscription?plans=1';

/** A refused Mera AI entry (`from` is where it came from, e.g. 'chat'). */
export function routeBlockedEntry(_from: string): void {
  const { aiOff, trialOffer } = useSubscriptionStore.getState();
  if (aiOff || trialOnOffer(trialOffer)) navigateToPage('feed');
  else router.push(PAYWALL_ROUTE);
}

/**
 * The switch turned on. `on`: the plan or this phone already allows it. Free days on offer are
 * started (`startTrial`'s answer). Otherwise `plans`: the paywall opens and the switch stays off.
 */
export async function turnMeraAiOn(): Promise<'on' | 'plans' | TrialStartResult> {
  if (meraAiWithoutChoice() !== 'off') {
    await setMeraAiOff(false);
    return 'on';
  }
  if (trialOnOffer(useSubscriptionStore.getState().trialOffer)) return startTrial();
  router.push(PAYWALL_ROUTE);
  return 'plans';
}

/** Where a reader goes to read for free: Explore's Places, on the first of their tabs. */
export function openFreeExplore(): void {
  const first = usePageOrderStore.getState().stored?.find((id) => sideOfPage(id) === 'places');
  navigateToPage((first as PageId | undefined) ?? 'world');
}

/** After the trial starts: For You's Profile page, then the Add a fact sheet over it. */
export function openForYouProfileWithAddFact(): void {
  navigateToPage('profile');
  openAddFactSheet();
}
