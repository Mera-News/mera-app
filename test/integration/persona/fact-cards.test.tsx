// The fact card's one wiring, shared by About you and setup: home first, numbers from the real topics,
// the folded card and the card that is not a button.
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { FlatList, StyleSheet } from 'react-native';

import FactCard from '@/components/custom/facts/FactCard';
import { NO_WORK } from '@/components/custom/facts/fact-work';
import { useFactCards } from '@/components/custom/facts/use-fact-cards';
import ProfileHub from '@/components/custom/you/ProfileHub';
import database from '@/lib/database';
import { addFact, deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { createTopics, getByFact } from '@/lib/database/services/topic-service';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
}));
jest.mock('@/components/custom/floating-chat/ChatSample', () => () => null);

const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;
// Apart in time: the order is by creation, and a shared millisecond falls back to the random id.
const add = async (statement: string) => {
    const fact = await addFact(statement);
    await new Promise((r) => setTimeout(r, 5));
    return fact;
};
const cardIds = () =>
    screen.getAllByTestId(/^fact-card-(?!remove-|chips-|line-|retry-|spinner-)/).map((n) => n.props.testID.slice(10));

beforeAll(initI18nEn);
afterEach(async () => {
    await act(async () => {
        for (const f of await getFacts()) await deleteFact(f.id);
    });
});

it('puts home first, then newest first; a new card lands under home and is scrolled to', async () => {
    const home = await add('Lives in Testland');
    const old = await add('I row on the Amstel');
    const recent = await add('I sail at weekends');
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    await render(<ProfileHub header={header} active />);
    await waitFor(() => expect(cardIds()).toEqual([home.id, recent.id, old.id]));
    expect(scroll).not.toHaveBeenCalled();
    let added = '';
    await act(async () => void (added = (await add('I keep bees')).id));
    await waitFor(() => expect(cardIds()).toEqual([home.id, added, recent.id, old.id]));
    expect(scroll).toHaveBeenCalledWith({ offset: 0, animated: false });
    scroll.mockRestore();
});

it('reads topics again for a new session key, so the count is the topics left', async () => {
    const fact = await add('I cycle to work');
    await createTopics([
        { factId: fact.id, text: 'cycling', weight: 1 },
        { factId: fact.id, text: 'bike lanes', weight: 1 },
    ]);
    const hook = await renderHook(({ key }: { key: string }) => useFactCards(key, true), { initialProps: { key: '1' } });
    await waitFor(() => expect(hook.result.current(fact).props.stats?.topics).toBe(2));
    expect(hook.result.current(fact)).toMatchObject({ hasTopics: true, stories: 0 });
    const [topic] = await getByFact(fact.id);
    await database.write(() => topic.destroyPermanently());
    await hook.rerender({ key: '2' });
    await waitFor(() => expect(hook.result.current(fact).props.stats?.topics).toBe(1));
});

const fact = { id: 'f1', statement: 'works as a software engineer', metadata: {} } as unknown as Fact;
const stats = { high: 1, medium: 3, low: 5, unread: 9, waiting: false, newestMs: null, lastNewMs: null, topics: 15 };

it('folded: the title on one line and the remove button, nothing else', async () => {
    const onRemove = jest.fn();
    await render(<FactCard folded fact={fact} stats={stats} work={NO_WORK} progress="failed" onRetry={jest.fn()} onRemove={onRemove} />);
    expect(screen.getByText('Works as a software engineer').props.numberOfLines).toBe(1);
    expect(screen.getByTestId('fact-card-f1').props.accessibilityLabel).toBe('Works as a software engineer');
    expect(screen.queryByText('1 high')).toBeNull();
    expect(screen.queryByTestId('fact-card-line-f1')).toBeNull();
    expect(screen.queryByTestId('fact-card-retry-f1')).toBeNull();
    await fireEvent.press(screen.getByTestId('fact-card-remove-f1'));
    expect(onRemove).toHaveBeenCalled();
});

it('without a press: not a button, and remove and Try again are each reachable', async () => {
    const onRetry = jest.fn();
    await render(<FactCard fact={fact} stats={null} work={NO_WORK} progress="failed" onRetry={onRetry} onRemove={jest.fn()} />);
    const body = screen.getByTestId('fact-card-f1');
    expect(body.props.accessibilityRole).toBeUndefined();
    // A screen reader cannot step into an accessible view.
    expect(body.props.accessible).toBe(false);
    const retry = screen.getByTestId('fact-card-retry-f1');
    expect(retry.props.accessible).not.toBe(false);
    expect(screen.getByTestId('fact-card-remove-f1').props.accessible).not.toBe(false);
    await fireEvent.press(retry);
    expect(onRetry).toHaveBeenCalled();
    // The pill is a column with a minimum height: it centres its words itself.
    const pill = screen.getByText('Try again').parent!;
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ minHeight: 28, justifyContent: 'center' });
});

it('without a press and nothing to retry, the card still reads as one element', async () => {
    await render(<FactCard fact={fact} stats={stats} work={NO_WORK} onRemove={jest.fn()} />);
    const body = screen.getByTestId('fact-card-f1');
    expect(body.props.accessible).toBe(true);
    expect(body.props.accessibilityLabel).toContain('9 unread');
});

// Jest measures no layout, so these pin the two style rules the card's height rests on.
it('without a press the body is laid out in a row, so its height is the card\'s height', async () => {
    await render(<FactCard fact={fact} stats={null} work={NO_WORK} progress="failed" onRetry={jest.fn()} onRemove={jest.fn()} />);
    // In a column its `flex: 1` is a height of nothing, and the body hangs out of the card.
    expect(StyleSheet.flatten(screen.getByTestId('fact-card-f1').props.style).flexDirection).toBe('row');
});

it.each([
    [1, -13.5],
    [2, -5],
    [3.1, -5],
])('at text scale %s "Try again" takes the height of the line it replaces', async (fontScale, margin) => {
    const size = jest.spyOn(require('react-native/Libraries/Utilities/useWindowDimensions'), 'default').mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
    await render(<FactCard fact={fact} stats={null} work={NO_WORK} progress="failed" onRetry={jest.fn()} onRemove={jest.fn()} />);
    expect(StyleSheet.flatten(screen.getByTestId('fact-card-retry-f1').props.style).marginVertical).toBe(margin);
    size.mockRestore();
});
