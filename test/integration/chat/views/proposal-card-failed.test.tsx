// "Changes applied" on a proposal card is a claim about storage: it may show only when the confirm
// tap changed something. Nothing applied keeps the card open and says the step didn't finish.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import ProposalCard from '@/components/custom/floating-chat/ProposalCard';
import { getFacts } from '@/lib/database/services/fact-service';
import type { StagedProposal } from '@/lib/llm/types';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { initI18nEn } from '@/test/helpers';
import '@/test/helpers';

jest.setTimeout(20_000);
beforeAll(async () => { await initI18nEn(); });

async function confirm(action: StagedProposal['actions'][number]) {
  const proposal: StagedProposal = { id: 'p1', explanation: 'x', expectedEffects: '', actions: [action] };
  useFloatingChatStore.getState().setProposal(proposal);
  const view = await render(<ProposalCard proposal={proposal} isLast />);
  await fireEvent.press(view.getByText('Yes, do it'));
  return view;
}

it('a confirm that applied nothing never says "Changes applied", and the card can be tapped again', async () => {
  const view = await confirm({ type: 'retire_topic', topicText: 'no such topic' });
  await waitFor(() => expect(view.getByText("That step didn't finish")).toBeTruthy());
  expect(view.queryByText('Changes applied')).toBeNull();
  expect(view.getByText('Yes, do it')).toBeTruthy();
  expect(useFloatingChatStore.getState().proposal?.id).toBe('p1');
});

it('a confirm that stored the change says so', async () => {
  const view = await confirm({ type: 'add_fact', statement: 'Likes chess' });
  await waitFor(() => expect(view.getByText('Changes applied')).toBeTruthy());
  expect((await getFacts()).map((f) => f.statement)).toContain('Likes chess');
});
