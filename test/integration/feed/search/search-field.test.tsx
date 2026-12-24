import { render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import ExploreSearchBar from '@/components/custom/explore/ExploreSearchBar';

// iOS reuses text fields: one that sets no lineHeight draws its placeholder at the last field's.
it('sets its own line height, so the placeholder sits on the cursor line', async () => {
  const view = await render(<ExploreSearchBar query="" onChangeQuery={jest.fn()} placeholder="Search all news" autoFocus />);
  const style = StyleSheet.flatten(view.getByPlaceholderText('Search all news').props.style);
  expect(style).toMatchObject({ height: 44, fontSize: 16, lineHeight: 20 });
});
