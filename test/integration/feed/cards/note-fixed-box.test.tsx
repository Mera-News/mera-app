// The Feed card's note box keeps one size whatever the note's length, and a long note is drawn
// smaller instead of cut (owner).
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ReasonNote from '@/components/custom/cards/ReasonNote';

jest.mock('@/components/custom/TranslatableDynamic', () => {
  const ReactActual = require('react');
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ text, style, numberOfLines }: { text: string; style?: object; numberOfLines?: number }) =>
      ReactActual.createElement(Text, { testID: 'note-words', style, numberOfLines }, text),
  };
});
jest.mock('@/components/custom/cards/FactChips', () => ({ useMatchedFacts: () => [] }));

const note = (reason: string) => <ReasonNote relevance={0.65} reason={reason} topicIds={[]} testID="note" maxNoteLines={4} />;
const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, number>;
const layout = (height: number) => fireEvent(screen.getByTestId('note-fit'), 'layout', { nativeEvent: { layout: { height } } });

it('draws a short and a long note in the same box, without a line clamp', async () => {
  const view = await render(note('Short.'));
  const height = styleOf('note').height;
  expect(height).toBeGreaterThan(0);
  await view.rerender(note('A much longer note. '.repeat(10)));
  expect(styleOf('note').height).toBe(height);
  expect(screen.getByTestId('note-words').props.numberOfLines).toBeUndefined();
});

it('shrinks a note that does not fit, keeps the line height ratio and the box', async () => {
  await render(note('A much longer note. '.repeat(10)));
  const box = styleOf('note').height;
  await layout(400);
  const small = styleOf('note-words');
  expect(small.fontSize).toBeLessThan(14);
  expect(small.lineHeight / small.fontSize).toBeGreaterThanOrEqual(1.35);
  expect(styleOf('note').height).toBe(box);
});

it('leaves a note that fits at its own size', async () => {
  await render(note('Short.'));
  await layout(20);
  expect(styleOf('note-words').fontSize).toBeUndefined();
});

it('centres the words under the badge row, waiting and written alike', async () => {
  const centred = { flexGrow: 1, justifyContent: 'center' };
  const view = await render(
    <ReasonNote relevance={0.65} reason="" pendingMode="writing" topicIds={[]} testID="note" reserveNoteLines={4} />,
  );
  expect(styleOf('note-body')).toMatchObject(centred);
  await view.rerender(note('Short.'));
  expect(styleOf('note-text')).toMatchObject(centred);
});
