// The fact card as About you draws it: the numbers come in as props, the card only says them.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import FactCard from '@/components/custom/facts/FactCard';
import type { FactStats } from '@/components/custom/facts/fact-stats';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);
afterEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'en' });
    useDisplayPrefsStore.setState({ liteMode: false });
});

const HOUR = 3_600_000;
const STATEMENT = 'works as a software engineer';
const fact = (metadata: object = {}) => ({ id: 'f1', statement: STATEMENT, metadata }) as unknown as Fact;
const stats = (over: Partial<FactStats> = {}): FactStats => ({
    high: 1,
    medium: 3,
    low: 5,
    unread: 9,
    waiting: false,
    newestMs: Date.now() - HOUR,
    lastNewMs: Date.now() - HOUR,
    topics: 15,
    ...over,
});
const NONE = { high: 0, medium: 0, low: 0, unread: 0, newestMs: null };

async function card(f: Fact, s: FactStats | null, reading = false, onPress = jest.fn(), onRemove = jest.fn()) {
    await render(<FactCard fact={f} stats={s} reading={reading} onPress={onPress} onRemove={onRemove} />);
    return { onPress, onRemove };
}
const line = () => screen.getByTestId('fact-card-line-f1').props.children as string;
const spoken = () => screen.getByTestId('fact-card-f1').props.accessibilityLabel as string;

it('unread and scored: chips by level, then unread, newest and topics, all spoken', async () => {
    await card(fact(), stats());
    expect(screen.getByText('Works as a software engineer').props.numberOfLines).toBe(2);
    for (const chip of ['1 high', '3 medium', '5 low']) expect(screen.getByText(chip)).toBeTruthy();
    expect(line()).toBe('9 unread · Newest 1h ago · 15 topics');
    expect(spoken()).toBe('Works as a software engineer, 1 high, 3 medium, 5 low, 9 unread · Newest 1h ago · 15 topics');
});

it('a zero never shows: no chip, no topics part, and "Just now" takes a small letter', async () => {
    await card(fact(), stats({ high: 0, low: 0, unread: 3, topics: 0, newestMs: Date.now() }));
    expect(screen.queryByText(/^0 /)).toBeNull();
    expect(line()).toBe('3 unread · Newest just now');
});

it('an end date takes the place of the newest time', async () => {
    await card(fact({ ends_at: ['2099-12-31'] }), stats());
    expect(line()).toBe('9 unread · 15 topics · ends Dec 31');
});

it('a raised level takes the place of the topic count', async () => {
    await card(fact({ feed_level: 'high' }), stats());
    expect(line()).toBe('9 unread · Newest 1h ago · High only');
});

it('raised and ending: unread, level, end', async () => {
    await card(fact({ feed_level: 'medium', ends_at: ['2099-12-31'] }), stats());
    expect(line()).toBe('9 unread · Medium and high · ends Dec 31');
});

it('reading with nothing scored: says so with a spinner instead of chips', async () => {
    await card(fact(), stats({ ...NONE, unread: 4, waiting: true }), true);
    expect(screen.getByText('Mera is reading')).toBeTruthy();
    expect(line()).toBe('4 unread · 15 topics');
    expect(spoken()).toBe('Works as a software engineer, Mera is reading, 4 unread · 15 topics');
});

it('reading with some scored: chips, and the line says it', async () => {
    await card(fact(), stats({ high: 0, medium: 1, low: 0, unread: 4 }), true);
    expect(screen.getByText('1 medium')).toBeTruthy();
    expect(line()).toBe('4 unread · Mera is reading · 15 topics');
});

it('the spinner stands still with motion off', async () => {
    useDisplayPrefsStore.setState({ liteMode: true });
    await card(fact(), stats({ ...NONE, unread: 4 }), true);
    expect(screen.getByTestId('fact-card-spinner-f1', { includeHiddenElements: true }).props.animating).toBe(false);
});

it('nothing unread: says so, then the last new one and the topics', async () => {
    await card(fact(), stats({ ...NONE, lastNewMs: Date.now() - 49 * HOUR, topics: 6 }));
    expect(screen.getByText('Nothing new')).toBeTruthy();
    expect(line()).toBe('Last new one 2d ago · 6 topics');
});

it('a fact that starts later shows only the start line', async () => {
    await card(fact({ starts_at: ['2099-03-01'] }), stats());
    expect(screen.queryByText(/high|unread|Nothing new/)).toBeNull();
    expect(line()).toBe('Stories start on Mar 1');
});

it('no stats yet: the chip row keeps its height and the line is empty', async () => {
    await card(fact(), null);
    expect(StyleSheet.flatten(screen.getByTestId('fact-card-chips-f1').props.style).minHeight).toBe(28);
    expect(line()).toBe('');
    expect(spoken()).toBe('Works as a software engineer');
});

it('Arabic: chips and the card run from the right', async () => {
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await card(fact(), stats());
    expect(StyleSheet.flatten(screen.getByTestId('fact-card-chips-f1').props.style).flexDirection).toBe('row-reverse');
});

it('minus removes without opening, by touch and by the screen reader action; ids only in testIDs', async () => {
    const { onPress, onRemove } = await card(fact(), stats());
    await fireEvent.press(screen.getByTestId('fact-card-remove-f1', { includeHiddenElements: true }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    const root = screen.getByTestId('fact-card-f1');
    expect(root.props.accessibilityActions).toEqual([{ name: 'remove', label: 'Remove fact' }]);
    await fireEvent(root, 'accessibilityAction', { nativeEvent: { actionName: 'remove' } });
    expect(onRemove).toHaveBeenCalledTimes(2);
    expect(onPress).not.toHaveBeenCalled();
});

it('unread, none scored and not reading: the row keeps its height, empty, and the line says it', async () => {
    await card(fact(), stats({ ...NONE, unread: 4 }));
    const row = screen.getByTestId('fact-card-chips-f1');
    expect(StyleSheet.flatten(row.props.style).minHeight).toBe(28);
    expect(row.children).toHaveLength(0);
    expect(line()).toBe('4 unread · 15 topics');
});

it('a quiet card is as tall as one with chips', async () => {
    await card(fact(), stats({ ...NONE }));
    expect(StyleSheet.flatten(screen.getByTestId('fact-card-chips-f1').props.style).minHeight).toBe(28);
});
