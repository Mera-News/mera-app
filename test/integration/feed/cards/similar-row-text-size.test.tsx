// "1 more report" grows with the text size: a fixed row height cut it off.
import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import SimilarArticlesRow from '@/components/custom/cards/SimilarArticlesRow';

it('keeps a least height and no fixed one', async () => {
    await render(<SimilarArticlesRow count={1} variant="reports" />);
    const style = StyleSheet.flatten(screen.getByTestId('card-similar-articles').props.style);
    expect(style.minHeight).toBe(18);
    expect(style.height).toBeUndefined();
});
