import { sectionTitle, sectionTitleIsContent, type Translate } from '@/components/custom/for-you/section-title';
import type { FactRow } from '@/lib/stores/fact-rows-selector';

// Stub `t`: echoes the key plus any interpolation, so the assertions pin BOTH
// the key used and the values passed to it.
const t = ((key: string, options?: Record<string, unknown>) =>
  options ? `${key}|${JSON.stringify(options)}` : key) as unknown as Translate;

function row(o: Partial<FactRow>): FactRow {
  return {
    factId: o.factId ?? 'sec',
    kind: o.kind,
    countryCode: o.countryCode,
    statement: o.statement ?? '',
    factStatement: null,
    latestAddedMs: 0,
    unreadCount: 0,
    groups: [],
    ...o,
  };
}

describe('sectionTitle', () => {
  it('uses the fact statement for a fact section', () => {
    expect(sectionTitle(t, row({ kind: 'fact', statement: 'Lives in Amsterdam' }))).toBe(
      'Lives in Amsterdam',
    );
  });

  it('treats an absent kind as a fact section (legacy FactRow literals)', () => {
    expect(sectionTitle(t, row({ statement: 'Lives in Amsterdam' }))).toBe('Lives in Amsterdam');
  });

  it('promises the COMPLEMENT for GLOBAL, never a superlative', () => {
    // The server dedups a story to the FIRST scope carrying it and countries go
    // first, so a big domestic story is in the country section and NOT here.
    // "Top global headlines" would promise what this section deliberately omits.
    expect(sectionTitle(t, row({ kind: 'headline-global' }))).toBe('forYou.headlineSectionGlobal');
  });

  it('names the country (no count promised) for a country section', () => {
    expect(sectionTitle(t, row({ kind: 'headline-country', countryCode: 'IN' }))).toBe(
      'forYou.headlineSectionCountry|{"country":"India"}',
    );
  });

  it('resolves the display name from a lower-case code too', () => {
    // `countryNameForAlpha2` is the app's existing authority (getCountryName),
    // which spells out abbreviated and "The" aliases ("Netherlands").
    expect(sectionTitle(t, row({ kind: 'headline-country', countryCode: 'nl' }))).toBe(
      'forYou.headlineSectionCountry|{"country":"the Netherlands"}',
    );
  });

  it.each([
    ['US', 'the United States'],
    ['GB', 'the United Kingdom'],
    ['PH', 'the Philippines'],
    ['IM', 'the Isle of Man'],
    ['MP', 'the Northern Mariana Islands'],
    ['CG', 'the Congo'],
    ['NF', 'Norfolk Island'],
    ['CZ', 'Czechia'],
  ])('reads %s inside an English sentence as "%s"', (countryCode, country) => {
    expect(sectionTitle(t, row({ kind: 'headline-country', countryCode }))).toBe(
      `forYou.headlineSectionCountry|${JSON.stringify({ country })}`,
    );
  });

  // A combined fact ("A; B") titled its section with both statements, five
  // lines tall. The title is the first; the full text stays on the row.
  it('titles a fact section with the first of a combined statement', () => {
    const r = row({
      kind: 'fact',
      statement: 'Expat from India living in Nieuw-West, Amsterdam, EU; Lives in Nieuw-West, Amsterdam, EU',
    });
    expect(sectionTitle(t, r)).toBe('Expat from India living in Nieuw-West, Amsterdam, EU');
    expect(r.statement).toContain('; Lives in');
  });

  it('falls back to the raw code when no display name resolves', () => {
    expect(sectionTitle(t, row({ kind: 'headline-country', countryCode: 'ZZ' }))).toBe(
      'forYou.headlineSectionCountry|{"country":"ZZ"}',
    );
  });
});

describe('sectionTitleIsContent', () => {
  it('runtime-translates only a fact statement, never the headline sections\' i18n titles', () => {
    expect(sectionTitleIsContent(row({ kind: 'fact', statement: 'Lives in Amsterdam' }))).toBe(true);
    expect(sectionTitleIsContent(row({ statement: 'Lives in Amsterdam' }))).toBe(true);
    expect(sectionTitleIsContent(row({ kind: 'headline-global' }))).toBe(false);
    expect(sectionTitleIsContent(row({ kind: 'headline-country', countryCode: 'NL' }))).toBe(false);
  });
});
