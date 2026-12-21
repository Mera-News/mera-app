// A reader whose Feed is empty never reaches the inbox, so the same hygiene card sits in the Feed's
// empty state (FeedShortcuts) while an offer waits. No new offers are made; one queued by an older
// build still shows and still works. The real card, hook, services and in-memory DB.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import FeedShortcuts from '@/components/custom/feed/FeedShortcuts';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { getPendingProposals } from '@/lib/database/services/hygiene-service';
import { setSetting } from '@/lib/database/services/setting-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { getActiveForTopicReconcile } from '@/lib/database/services/tracked-story-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import i18n from '@/lib/i18n';
import { ACTION_NAMES } from '@/lib/news-harness/persona-management/action-names';
import type { HygieneProposal } from '@/lib/news-harness/persona-management/fact-hygiene';
import { toastManager } from '@/lib/toast-manager';
import * as tracking from '@/lib/tracking/track-actions';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() }, useIsFocused: () => true }));
jest.mock('@/lib/explore/world-pages', () => ({ useWorldPages: () => ({ pages: [], countries: [] }) }));

const BLANK = { origin: 'article', surface: 'follow-instead', articleId: '', title: '' } as const;

/** An offer exactly as older builds queued it: a no-stake offer takes the fact, a flood moves one topic. */
async function pendingOffer(trigger: 'no_stake' | 'flood') {
  const fact = await addFact('Follows football', undefined, { attribute: 'topics' });
  // A second topic stays with the fact, so moving the first leaves the fact standing.
  const [topic] = await createTopics(
    ['premier league', 'quiet one'].map((text) => ({ text, factId: fact.id, weight: 1, status: 'active', provenance: 'llm' })),
  );
  const noStake = trigger === 'no_stake';
  const offer: HygieneProposal = {
    id: noStake ? `follow_instead:fact:${fact.id}` : 'follow_instead:topic:premier league',
    kind: 'follow_instead',
    subject: { facts: [fact.statement], topics: ['Football'] },
    targetFactIds: [fact.id],
    targetTopicIds: [topic.id],
    ops: [
      { type: 'follow_story', label: 'Football', searchText: 'football', subject: BLANK },
      ...(noStake
        ? [{ type: 'delete_fact' as const, factId: fact.id }]
        : [{ type: 'persona_action' as const, action: { action_type: ACTION_NAMES.RETIRE_TOPIC, topicId: topic.id } }]),
    ],
    invertible: !noStake,
  };
  await setSetting('hygiene_pending_proposals', JSON.stringify([offer]));
  const [pending] = await getPendingProposals();
  return pending;
}

const confirmDialog = async () => {
  await waitFor(() => expect(useDialogQueue.getState().queue).toHaveLength(1));
  const [dialog] = useDialogQueue.getState().queue;
  await act(async () => settleDialog(dialog.id, true));
  return dialog;
};

let syncNow: jest.SpyInstance;
let success: jest.SpyInstance;

beforeEach(async () => {
  await initI18nEn();
  useDialogQueue.setState({ queue: [] });
  syncNow = jest.spyOn(tracking, 'syncFollowedStoryNow').mockResolvedValue();
  success = jest.spyOn(toastManager, 'showSuccess').mockImplementation(() => undefined as never);
});
afterEach(() => {
  syncNow.mockRestore();
  success.mockRestore();
});

it('shows nothing extra with no offer waiting', async () => {
  await render(<FeedShortcuts reading={false} />);

  expect(await screen.findByTestId('feed-shortcuts')).toBeTruthy();
  expect(screen.queryByText(i18n.t('hygiene.titleFollowInstead'))).toBeNull();
});

it('words a no-stake offer, and accepting takes the fact and fills Followed stories', async () => {
  const offer = await pendingOffer('no_stake');
  await render(<FeedShortcuts reading={false} />);

  expect(await screen.findByText(i18n.t('hygiene.titleFollowInstead'))).toBeTruthy();
  expect(screen.getByText(i18n.t('hygiene.summary.followInsteadNoStake', { topic: 'Football' }))).toBeTruthy();
  expect(screen.getByText(i18n.t('hygiene.effectFollowInstead'))).toBeTruthy();
  expect(screen.getByText(i18n.t('hygiene.keepFact'))).toBeTruthy();

  fireEvent.press(screen.getByTestId(`hygiene-accept-${offer.id}`));
  const dialog = await confirmDialog();

  expect(dialog.body).toBe(i18n.t('hygiene.followInsteadFactGoes', { fact: 'Follows football', topic: 'Football' }));
  expect(dialog.destructive).toBe(true);
  await waitFor(async () => expect(await getActiveForTopicReconcile()).toHaveLength(1));
  await waitFor(async () => expect(await getFacts()).toEqual([]));
  await waitFor(() => expect(success).toHaveBeenCalledWith(i18n.t('hygiene.followInsteadDoneTitle', { topic: 'Football' }), i18n.t('hygiene.followInsteadDoneBody')));
  expect(syncNow).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByText(i18n.t('hygiene.titleFollowInstead'))).toBeNull());
});

it('words a flood, and its dialog says the fact stays', async () => {
  const offer = await pendingOffer('flood');
  await render(<FeedShortcuts reading={false} />);

  expect(await screen.findByText(i18n.t('hygiene.summary.followInsteadFlood', { topic: 'Football' }))).toBeTruthy();

  fireEvent.press(screen.getByTestId(`hygiene-accept-${offer.id}`));
  const dialog = await confirmDialog();

  expect(dialog.body).toBe(i18n.t('hygiene.followInsteadTopicMoves', { topic: 'Football' }));
  expect(dialog.destructive).toBeFalsy();
  await waitFor(async () => expect(await getActiveForTopicReconcile()).toHaveLength(1));
  expect(await getFacts()).toHaveLength(1);
});

it('Keep it as a fact is one tap: no dialog, the fact stays, and it does not come back', async () => {
  const offer = await pendingOffer('no_stake');
  await render(<FeedShortcuts reading={false} />);

  fireEvent.press(await screen.findByTestId(`hygiene-reject-${offer.id}`));

  await waitFor(() => expect(screen.queryByText(i18n.t('hygiene.titleFollowInstead'))).toBeNull());
  expect(useDialogQueue.getState().queue).toEqual([]);
  expect(await getFacts()).toHaveLength(1);
  expect(await getActiveForTopicReconcile()).toEqual([]);
  expect(await getPendingProposals()).toEqual([]);
});

it('cancelling the dialog changes nothing', async () => {
  const offer = await pendingOffer('no_stake');
  await render(<FeedShortcuts reading={false} />);

  fireEvent.press(await screen.findByTestId(`hygiene-accept-${offer.id}`));
  await waitFor(() => expect(useDialogQueue.getState().queue).toHaveLength(1));
  await act(async () => settleDialog(useDialogQueue.getState().queue[0].id, false));

  expect(await getFacts()).toHaveLength(1);
  expect((await getPendingProposals()).map((p) => p.id)).toEqual([offer.id]);
  expect(screen.getByText(i18n.t('hygiene.titleFollowInstead'))).toBeTruthy();
});
