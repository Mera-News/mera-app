import { CARD_PALETTES, inAppCardPalette } from '@/components/custom/share-stats/card-theme';

describe('inAppCardPalette', () => {
  it("follows the app's theme, so light Stats cards get dark ink", () => {
    expect(inAppCardPalette('light')).toBe(CARD_PALETTES.light);
    expect(inAppCardPalette('dark')).toBe(CARD_PALETTES.dark);
  });
});

describe('share card palettes', () => {
  it('are the flat fixed literals, with crimson for marks only', () => {
    const { dark, light } = CARD_PALETTES;
    expect([dark.base, dark.primary, dark.secondary, dark.muted, dark.rule]).toEqual(['#1E1E1E', '#E8E8E8', '#B4B4B6', '#8E8E92', '#3A3A3D']);
    expect([light.base, light.primary, light.secondary, light.muted, light.rule]).toEqual(['#EEEEF2', '#1E1E1E', '#424242', '#5F5F66', '#D6D6DC']);
    for (const p of [dark, light]) {
      expect(p.accent).toBe('#D93A3A');
      expect([p.primary, p.secondary, p.muted]).not.toContain(p.accent);
    }
  });
});
