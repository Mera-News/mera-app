// A chat fact card offers "Follow as a story instead": one tap follows the statement and saves no fact.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { FactChoiceCard } from '@/components/custom/floating-chat/FactChoiceCard';
import { factChoiceGroupId, readGroupResolutions } from '@/lib/chat-tools/fact-choice-resolution';
import { getFacts } from '@/lib/database/services/fact-service';
import { observeActive } from '@/lib/database/services/tracked-story-service';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import * as trackActions from '@/lib/tracking/track-actions';
import { initI18nEn } from '@/test/helpers';
import { resetChatModules } from '@/test/integration/chat/_helpers';
import { firstValueFrom } from 'rxjs';
import '@/test/helpers';

const options = ['Wants storm warnings for Lyon'];
const groupId = factChoiceGroupId(0, options);
const baseResult = { success: true, staged: true, pendingFacts: [{ index: 0, groupId, options, questionnaireAttribute: null }], groupResolutions: {} };

beforeAll(() => initI18nEn());
beforeEach(() => {
  resetChatModules();
  jest.spyOn(trackActions, 'syncFollowedStoryNow').mockResolvedValue();
  jest.spyOn(require('@/lib/scheduler/AppScheduler').AppScheduler, 'trigger').mockResolvedValue('started');
});
afterEach(() => jest.restoreAllMocks());

it('follows the statement, saves no fact and resolves the group as followed', async () => {
  const view = await render(
    <FactChoiceCard resultKey="m1::0" baseResult={baseResult} groupIndex={0} groupId={groupId} options={options} questionnaireAttribute={null} />,
  );
  await fireEvent.press(view.getByTestId('fact-choice-follow-instead-0'));

  await waitFor(async () => expect(await firstValueFrom(observeActive())).toHaveLength(1));
  expect((await firstValueFrom(observeActive()))[0].llmHeadline).toBe(options[0]);
  expect(await getFacts()).toHaveLength(0);
  const result = useFloatingChatStore.getState().toolCallResults['m1::0'];
  expect(readGroupResolutions(result)?.[groupId]).toMatchObject({ status: 'followed', label: options[0] });
});

it('is not offered on a card from an earlier conversation', async () => {
  const view = await render(
    <FactChoiceCard resultKey="m1::0" baseResult={baseResult} groupIndex={0} groupId={groupId} options={options} questionnaireAttribute={null} stale />,
  );
  expect(view.queryByTestId('fact-choice-follow-instead-0')).toBeNull();
});

it('shows the end day it will save, so the reader sees a fact that will remove itself before tapping Add', async () => {
  const view = await render(
    <FactChoiceCard resultKey="m1::0" baseResult={baseResult} groupIndex={0} groupId={groupId} options={['Has exams until 20 January']} questionnaireAttribute={null} endsAt="2027-01-20" />,
  );
  expect(view.getByTestId('fact-choice-ends-0').props.children).toEqual(['Ends', ': ', 'January 20, 2027']);
});
