// A fact card for a dated event asks when its stories start, and every way of saving it stores that day.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import ChatThread from '@/components/custom/floating-chat/ChatThread';
import { FactChoiceCard } from '@/components/custom/floating-chat/FactChoiceCard';
import type { ChatThreadProps } from '@/components/custom/floating-chat/types';
import { factChoiceGroupId } from '@/lib/chat-tools/fact-choice-resolution';
import { factEndsAt, factStartsAt } from '@/lib/database/services/fact-expiry';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { initI18nEn } from '@/test/helpers';
import { resetChatModules } from '@/test/integration/chat/_helpers';
import '@/test/helpers';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  const R = jest.requireActual('react');
  return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? R.createElement(View, null, children) : null) };
});

const RIO = 'Travelling to Rio de Janeiro from 19 to 30 January 2027';
const hidden = { includeHiddenElements: true };
const base = (options: string[]) => ({ success: true, staged: true, pendingFacts: [{ index: 0, groupId: factChoiceGroupId(0, options), options, questionnaireAttribute: null }], groupResolutions: {} });
const card = (statement: string, props: Partial<React.ComponentProps<typeof FactChoiceCard>> = {}) => (
  <FactChoiceCard resultKey="m1::0" baseResult={base([statement])} groupIndex={0} groupId={factChoiceGroupId(0, [statement])} options={[statement]} questionnaireAttribute={null} {...props} />
);
const saved = async (n = 1) => {
  await waitFor(async () => expect(await getFacts()).toHaveLength(n));
  return Object.fromEntries((await getFacts()).map((f) => [f.statement, [factStartsAt(f), factEndsAt(f)]]));
};

beforeAll(() => initI18nEn());
beforeEach(() => {
  // Only the clock is faked.
  jest.useFakeTimers({
    now: new Date(2026, 11, 23, 12),
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance'],
  });
  resetChatModules();
  jest.spyOn(require('@/lib/scheduler/AppScheduler').AppScheduler, 'trigger').mockResolvedValue('started');
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('a reader who skips the question gets a week before the first day', async () => {
  const view = await render(card(RIO, { firstDay: '2027-01-19', endsAt: '2027-01-30' }));
  expect(view.getByText('When should stories start?')).toBeTruthy();
  expect(view.getByTestId('fact-choice-start-0-weekBefore').props.accessibilityState).toMatchObject({ selected: true });
  expect(view.getByTestId('fact-choice-starts-0').props.children).toEqual(['Starts', ': ', 'January 12, 2027']);
  await fireEvent.press(view.getByTestId('fact-choice-add-0'));
  expect(await saved()).toEqual({ [RIO]: ['2027-01-12', '2027-01-30'] });
});

it('Now starts it at once', async () => {
  const view = await render(card(RIO, { firstDay: '2027-01-19', endsAt: '2027-01-30' }));
  await fireEvent.press(view.getByTestId('fact-choice-start-0-now'));
  expect(view.getByTestId('fact-choice-starts-0').props.children).toEqual(['Starts', ': ', 'Now']);
  await fireEvent.press(view.getByTestId('fact-choice-add-0'));
  expect(await saved()).toEqual({ [RIO]: [null, '2027-01-30'] });
});

it('a picked day is the start day', async () => {
  const view = await render(card(RIO, { firstDay: '2027-01-19', endsAt: '2027-01-30' }));
  await fireEvent.press(view.getByTestId('fact-choice-start-0-pick'));
  await fireEvent.press(view.getByTestId('fact-choice-start-0-calendar-day-2027-01-15', hidden));
  await fireEvent.press(view.getByTestId('fact-choice-add-0'));
  expect(await saved()).toEqual({ [RIO]: ['2027-01-15', '2027-01-30'] });
});

it('starts now when the week before has passed', async () => {
  const view = await render(card('Has exams from 27 to 29 December 2026', { firstDay: '2026-12-27', endsAt: '2026-12-29' }));
  expect(view.queryByTestId('fact-choice-start-0-weekBefore')).toBeNull();
  expect(view.getByTestId('fact-choice-start-0-now').props.accessibilityState).toMatchObject({ selected: true });
});

it('asks nothing for a fact with no dated event', async () => {
  const view = await render(card('Likes jazz'));
  expect(view.queryByText('When should stories start?')).toBeNull();
  expect(view.queryByTestId('fact-choice-starts-0')).toBeNull();
});

it('a rewording with no dates shows the days it keeps', async () => {
  const old = await addFact('Going to Rio', { starts_at: ['2027-01-12'], ends_at: ['2027-01-30'] });
  const view = await render(card('Going to Rio with the family', { replacesFactId: old.id }));
  await waitFor(() => expect(view.getByTestId('fact-choice-starts-0').props.children).toEqual(['Starts', ': ', 'January 12, 2027']));
  expect(view.getByTestId('fact-choice-ends-0').props.children).toEqual(['Ends', ': ', 'January 30, 2027']);
});

it('Add all keeps the start picked on one card and a week before on the other', async () => {
  const WEDDING = 'Attending a wedding in Pune on 6 February 2027';
  const groups = [
    { statement: RIO, firstDay: '2027-01-19', endsAt: '2027-01-30' },
    { statement: WEDDING, firstDay: '2027-02-06', endsAt: '2027-02-06' },
  ].map((g, i) => ({ ...g, groupIndex: i, groupId: factChoiceGroupId(i, [g.statement]) }));
  const baseResult = { success: true, staged: true, pendingFacts: groups.map((g) => ({ index: g.groupIndex, groupId: g.groupId, options: [g.statement], questionnaireAttribute: null })), groupResolutions: {} };
  const noop = () => {};
  const items = [
    { kind: 'fact-choice-bulk-row', key: 'bulk', resultKey: 'm1::0', baseResult, groups: groups.map((g) => ({ groupId: g.groupId, options: [g.statement], statement: g.statement, questionnaireAttribute: null, topicSkillId: null, replaces: null, firstDay: g.firstDay, endsAt: g.endsAt })) },
    ...groups.map((g) => ({ kind: 'fact-choice-card', key: g.groupId, resultKey: 'm1::0', baseResult, groupIndex: g.groupIndex, groupId: g.groupId, options: [g.statement], questionnaireAttribute: null, firstDay: g.firstDay, endsAt: g.endsAt })),
  ] as unknown as ChatThreadProps['items'];
  const view = await render(
    <ChatThread items={items} isStreaming={false} onLoadOlder={noop} hasOlder={false} isLoadingOlder={false} showHistoryButton={false} onRevealHistory={noop} starterChips={[]} onChipPress={noop} blockedMessage={null} bannerBlocksInput={false} showUnblockControls={false} unblockPending={false} onRequestUnblock={noop} onRefreshBlockStatus={noop} isRefreshingBlockStatus={false} onSend={noop} isInputDisabled={false} />,
  );
  await fireEvent.press(view.getByTestId('fact-choice-start-0-now', hidden));
  await fireEvent.press(view.getByTestId('fact-choice-add-all', hidden));
  expect(await saved(2)).toEqual({ [RIO]: [null, '2027-01-30'], [WEDDING]: ['2027-01-30', '2027-02-06'] });
});
