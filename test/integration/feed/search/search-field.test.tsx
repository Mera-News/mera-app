import { render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ExploreSearchBar from '@/components/custom/explore/ExploreSearchBar';

// iOS draws the placeholder of a field that opens focused at the BOTTOM of the input's box, so any
// height past the text's own pushes it off the cursor line.
it('gives the Search input no height beyond its text, and keeps the 44pt field tappable', async () => {
  const view = await render(<ExploreSearchBar query="" onChangeQuery={jest.fn()} placeholder="Search all news" autoFocus />);
  const input = view.getByPlaceholderText('Search all news');
  const style = StyleSheet.flatten(input.props.style);
  expect(style.height).toBeUndefined();
  expect(style.minHeight).toBeUndefined();
  expect(input.props.hitSlop).toEqual({ top: 14, bottom: 14 });
  expect(StyleSheet.flatten(view.getByTestId('explore-search-input').props.style).height).toBe(44);
});
