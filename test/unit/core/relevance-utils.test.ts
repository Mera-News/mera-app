import { getRelevanceLabel, relevanceLabelKey } from '../../../lib/relevance-utils';
import { bandOf } from '@/lib/news-harness/feed-select/ownership';

// relevance v3 (2026-08-05) band-ladder unification: both functions now read
// their band off `bandOf` (feed-select/ownership.ts) instead of a private
// hardcoded copy of the cutoffs — 0.4/0.6/0.8/1.0, not the old 0.3/0.53/0.77.
describe('getRelevanceLabel', () => {
  it('labels scores above 1.0 as Emergency Priority', () => {
    expect(getRelevanceLabel(1.5)).toBe('Emergency Priority Articles');
  });

  it('labels the high boundary (0.8, inclusive) as High Priority', () => {
    expect(getRelevanceLabel(0.8)).toBe('High Priority Articles');
    expect(getRelevanceLabel(1.0)).toBe('High Priority Articles');
  });

  it('labels the medium boundary (0.6, inclusive) as Medium Priority', () => {
    expect(getRelevanceLabel(0.6)).toBe('Medium Priority Articles');
    expect(getRelevanceLabel(0.79)).toBe('Medium Priority Articles');
  });

  it('labels scores at/above 0.4 (RENDER_GATE, inclusive) as Low Priority', () => {
    expect(getRelevanceLabel(0.4)).toBe('Low Priority Articles');
    expect(getRelevanceLabel(0.59)).toBe('Low Priority Articles');
  });

  it('labels just below the 0.4 boundary as Irrelevant', () => {
    expect(getRelevanceLabel(0.39)).toBe('Irrelevant Articles');
    expect(getRelevanceLabel(0)).toBe('Irrelevant Articles');
  });

  it('labels negative scores as Irrelevant', () => {
    expect(getRelevanceLabel(-1)).toBe('Irrelevant Articles');
  });
});

describe('relevanceLabelKey', () => {
  // relevanceLabelKey returns i18n KEYS for the pill's word (resolved by the
  // caller via i18n), unlike getRelevanceLabel which returns the English
  // section heading.
  it('returns the Unprocessed style for negative scores', () => {
    expect(relevanceLabelKey(-0.1)).toBe('relevance.unprocessed');
  });

  it('returns Emergency for scores above 1.0', () => {
    expect(relevanceLabelKey(1.1)).toBe('relevance.emergency');
  });

  it('returns High at the 0.8 boundary up to 1.0 inclusive', () => {
    expect(relevanceLabelKey(0.8)).toBe('relevance.high');
    expect(relevanceLabelKey(1.0)).toBe('relevance.high');
  });

  it('returns Med at the 0.6 boundary', () => {
    expect(relevanceLabelKey(0.6)).toBe('relevance.medium');
    expect(relevanceLabelKey(0.79)).toBe('relevance.medium');
  });

  it('returns Low at/above 0.4 (RENDER_GATE, inclusive)', () => {
    expect(relevanceLabelKey(0.4)).toBe('relevance.low');
    expect(relevanceLabelKey(0.59)).toBe('relevance.low');
  });

  it('returns Irrelevant just below 0.4 (but non-negative)', () => {
    expect(relevanceLabelKey(0.39)).toBe('relevance.irrelevant');
    expect(relevanceLabelKey(0)).toBe('relevance.irrelevant');
  });

  // Band-purity: relevanceLabelKey's band (once past the negative-sentinel
  // guard) must always agree with `bandOf` itself, for every boundary score the
  // ladder-unification wave cares about.
  it.each([0.4, 0.55, 0.6, 0.79, 0.8, 1.05])(
    'agrees with bandOf(%s) on which band a score belongs to',
    (relevance) => {
      const band = bandOf(relevance);
      const label = relevanceLabelKey(relevance);
      const expected: Record<string, string> = {
        EMERGENCY: 'relevance.emergency',
        HIGH: 'relevance.high',
        MEDIUM: 'relevance.medium',
        LOW: 'relevance.low',
        SUB_GATE: 'relevance.irrelevant',
      };
      expect(label).toBe(expected[band]);
    },
  );
});
