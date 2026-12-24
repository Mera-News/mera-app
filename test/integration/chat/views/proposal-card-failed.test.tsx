// "Changes applied" on a proposal card is a claim about storage: it may show only when the confirm
// tap changed something. A failure keeps the card open; a change that was not needed closes it quietly.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import ProposalCard from '@/components/custom/floating-chat/ProposalCard';
import { getFacts } from '@/lib/database/services/fact-service';
import { createTopics } from '@/lib/database/services/topic-service';
import type { StagedProposal } from '@/lib/llm/types';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { initI18nEn } from '@/test/helpers';
import '@/test/helpers';

jest.setTimeout(20_000);
beforeAll(async () => { await initI18nEn(); });
beforeEach(() => useFloatingChatStore.setState({ proposal: null, resolvedProposals: {} }));

async function confirm(...actions: StagedProposal['actions']) {
  const proposal: StagedProposal = { id: 'p1', explanation: 'x', expectedEffects: '', actions };
  useFloatingChatStore.getState().setProposal(proposal);
  const view = await render(<ProposalCard proposal={proposal} isLast />);
  await fireEvent.press(view.getByText('Yes, do it'));
  return view;
}

const BOOST = { type: 'set_topic_weight' as const, topicText: 'cricket', delta: 0.3 };

it('a confirm that failed never says "Changes applied", and the card can be tapped again', async () => {
  const view = await confirm(BOOST);
  await waitFor(() => expect(view.getByText("That step didn't finish")).toBeTruthy());
  expect(view.queryByText('Changes applied')).toBeNull();
  expect(view.getByText('Yes, do it')).toBeTruthy();
  expect(useFloatingChatStore.getState().proposal?.id).toBe('p1');
});

it('a topic already at full weight closes the card with "No changes.", not a failure', async () => {
  await createTopics([{ text: 'cricket', weight: 1, status: 'active' }]);
  const view = await confirm(BOOST);
  await waitFor(() => expect(view.getByText('No changes.')).toBeTruthy());
  expect(view.queryByText("That step didn't finish")).toBeNull();
  expect(view.queryByText('Changes applied')).toBeNull();
  expect(view.queryByText('Yes, do it')).toBeNull();
  expect(useFloatingChatStore.getState().proposal).toBeNull();
});

it('a card whose changes only partly landed says so, and cannot apply the first part twice', async () => {
  const view = await confirm({ type: 'add_fact', statement: 'Likes chess' }, BOOST);
  await waitFor(() => expect(view.getByText("Something didn't work")).toBeTruthy());
  expect(view.queryByText('Changes applied')).toBeNull();
  expect(view.queryByText('Yes, do it')).toBeNull();
});

it('a confirm that stored the change says so', async () => {
  const view = await confirm({ type: 'add_fact', statement: 'Likes chess' });
  await waitFor(() => expect(view.getByText('Changes applied')).toBeTruthy());
  expect((await getFacts()).map((f) => f.statement)).toContain('Likes chess');
});
