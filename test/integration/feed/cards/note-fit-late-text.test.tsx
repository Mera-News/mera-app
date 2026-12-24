// A long note always ends up inside its fixed box, also when its layout is reported before the box has
// heard which text is on screen. The real TranslatableDynamic; the native layout is played here: a view
// reports a height only when it changed, right after the commit. Faked: the translation service's request.
import { act, render, screen } from '@testing-library/react-native';
import React, { useLayoutEffect } from 'react';
import { Dimensions, StyleSheet, Text as RNText } from 'react-native';

import ReasonNote from '@/components/custom/cards/ReasonNote';
import { TYPE_SCALE } from '@/lib/algorithms/scale';
import { translationCacheKey, useAppLanguageStore } from '@/lib/stores/app-language-store';

jest.mock('@/components/custom/cards/FactChips', () => ({ useMatchedFacts: () => [] }));
jest.mock('@/lib/translation-service', () => ({
  ...jest.requireActual('@/lib/translation-service'),
  translateTextDetailed: () => new Promise(() => undefined),
}));

const LINES = 4;
const OS_SCALE = Dimensions.get('window').fontScale;
const LINE = TYPE_SCALE.sm.lineHeight * OS_SCALE;
const ENGLISH = 'Short note.';
const LONG = 'A much longer note about your city. '.repeat(10).trim();

let reported: number | null = null;
/** `screen` exists only after the first render. */
let live = false;
/** The note's natural height at its drawn size, for a box 300 pt wide. */
function naturalHeight(): number {
  const text = screen.getByTestId('note-fit').queryAll((n) => n.type === 'Text')[0]!;
  const { fontSize = TYPE_SCALE.sm.fontSize, lineHeight = TYPE_SCALE.sm.lineHeight } = StyleSheet.flatten(text.props.style) as { fontSize?: number; lineHeight?: number };
  const length = String(text.children.join('')).length;
  return Math.ceil(length / (300 / (fontSize * OS_SCALE * 0.5))) * lineHeight * OS_SCALE;
}
function reportLayout(): boolean {
  if (!live || !screen.queryByTestId('note-fit')) return false;
  const height = naturalHeight();
  if (height === reported) return false;
  reported = height;
  screen.getByTestId('note-fit').props.onLayout({ nativeEvent: { layout: { height } } });
  return true;
}
/** Reports the layout of the very commit that drew a new text, before the box's own update. */
function NativeLayout({ tick }: { tick: number }) {
  useAppLanguageStore((s) => s.cacheVersion);
  useLayoutEffect(() => void reportLayout());
  return <RNText>{tick}</RNText>;
}
async function settle() {
  for (let more = true, i = 0; more && i < 30; i++) await act(() => void (more = reportLayout()));
}

/** A translation lands in the store (its database write left out). */
const holdTranslation = (text: string, translated: string) =>
  useAppLanguageStore.setState((s) => ({
    cache: new Map(s.cache).set(translationCacheKey(text, null), translated),
    cacheVersion: s.cacheVersion + 1,
  }));

const page = (reason: string | null, tick: number) => (
  <>
    {reason ? <ReasonNote relevance={0.65} reason={reason} topicIds={[]} testID="note" maxNoteLines={LINES} /> : null}
    <NativeLayout tick={tick} />
  </>
);

beforeEach(() => {
  reported = null;
  live = false;
  useAppLanguageStore.setState({ appLanguage: 'en', cache: new Map() });
});

it('a long note on a card that just mounted', async () => {
  const view = await render(page(null, 0));
  live = true;
  await view.rerender(page(LONG, 1));
  await settle();
  expect(naturalHeight()).toBeLessThanOrEqual(LINES * LINE);
});

it('a long translation already held when the card mounts', async () => {
  useAppLanguageStore.setState({ appLanguage: 'de' });
  holdTranslation(ENGLISH, LONG);
  const view = await render(page(null, 0));
  live = true;
  await view.rerender(page(ENGLISH, 1));
  expect(screen.getByText(LONG)).toBeOnTheScreen();
  await settle();
  expect(naturalHeight()).toBeLessThanOrEqual(LINES * LINE);
});

it('a long translation that arrives later, and a short one after a long note is drawn at full size', async () => {
  useAppLanguageStore.setState({ appLanguage: 'de' });
  const view = await render(page(ENGLISH, 0));
  live = true;
  await settle();
  await act(() => holdTranslation(ENGLISH, LONG));
  expect(screen.getByText(LONG)).toBeOnTheScreen();
  await settle();
  expect(naturalHeight()).toBeLessThanOrEqual(LINES * LINE);

  await view.rerender(page('Another short note.', 1));
  await settle();
  expect(naturalHeight()).toBe(LINE);
});
