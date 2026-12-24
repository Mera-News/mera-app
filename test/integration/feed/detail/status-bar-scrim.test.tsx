// The clock on an article: white over a hero photo while that screen is in front, the app's own style elsewhere.
import { render } from '@testing-library/react-native';
import React from 'react';
import StatusBarScrim from '@/components/custom/StatusBarScrim';

let mockFocused = true;
jest.mock('@/lib/hooks/use-is-focused-safe', () => ({ useIsFocusedSafe: () => mockFocused }));
jest.mock('expo-status-bar', () => {
  const { View } = jest.requireActual('react-native');
  return { StatusBar: ({ style }: { style: string }) => <View testID={`status-bar-${style}`} /> };
});

beforeEach(() => {
  mockFocused = true;
});

it('asks for white glyphs over a hero', async () => {
  const view = await render(<StatusBarScrim overHero />);
  expect(view.queryByTestId('status-bar-light')).not.toBeNull();
});

it('lets go of them once another screen covers the article', async () => {
  mockFocused = false;
  const view = await render(<StatusBarScrim overHero />);
  expect(view.queryByTestId('status-bar-light')).toBeNull();
});

it('leaves the style alone with no hero', async () => {
  const view = await render(<StatusBarScrim />);
  expect(view.queryByTestId('status-bar-light')).toBeNull();
});
