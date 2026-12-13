import { render, screen } from '@testing-library/react-native';
import React from 'react';
import LanguageChip from '@/components/custom/browser/LanguageChip';
import { initI18nEn } from '@/test/helpers';

beforeAll(() => initI18nEn());

describe('sharpening chip', () => {
  it('says Sharpening with a spinner in the glyph slot', async () => {
    await render(<LanguageChip mode="sharpening" name="English" pageName="German" engine="cloud" expanded={false} onPress={() => {}} />);
    expect(screen.getByText(/Sharpening/)).toBeTruthy();
    expect(screen.getByTestId('browser-lang-sharpening')).toBeTruthy();
  });
});
