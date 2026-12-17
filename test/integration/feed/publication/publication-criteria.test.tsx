// PublicationHeader's reading criteria: the score line opens the five scores in place, each spoken with its
// value, a criterion the check did not rate is left out, and Full report opens the report; with nothing rated
// the line stays the plain link to the report. Faked: only the in-app browser.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import PublicationHeader from '@/components/custom/publication-page/PublicationHeader';
import type { PublicationReadingCriteria } from '@/lib/publication-profile-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { openInAppBrowser } from '@/lib/web-browser-utils';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/web-browser-utils', () => ({
    ...jest.requireActual('@/lib/web-browser-utils'),
    openInAppBrowser: jest.fn(() => Promise.resolve()),
}));

const ID = '0123456789abcdef01234567';
const ALL: PublicationReadingCriteria = { popups: 90, ads: 70, paywall: 64, structure: 95, translation: 92 };
const header = (readingCriteria: PublicationReadingCriteria | null) => (
    <PublicationHeader displayName="Le Monde" details="France" readingScore={82} reportPublisherId={ID} scoreReserved readingCriteria={readingCriteria} />
);

beforeAll(initI18nEn);
beforeEach(() => {
    (openInAppBrowser as jest.Mock).mockClear();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('the score line opens the five scores in place, in report order, each spoken with its score', async () => {
    await render(header(ALL));
    const line = screen.getByTestId('publication-reading-score');
    expect(line.props.accessibilityRole).toBe('button');
    expect(line.props.accessibilityLabel).toBe('Phone reading score 82 out of 100');
    expect(line.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId('publication-criteria')).toBeNull();
    const slotBefore = StyleSheet.flatten(screen.getByTestId('publication-score-slot').props.style);

    await fireEvent.press(line);
    expect(screen.getByTestId('publication-reading-score').props.accessibilityState).toMatchObject({ expanded: true });
    const rows = screen.getAllByTestId(/^publication-criterion-/).map((n) => n.props.accessibilityLabel);
    expect(rows).toEqual([
        'Pop-ups, 90 out of 100',
        'Ads, 70 out of 100',
        'Paywall, 64 out of 100',
        'Page structure, 95 out of 100',
        'Translation, 92 out of 100',
    ]);
    // The block sits outside the reserved slot: the slot keeps its size.
    expect(StyleSheet.flatten(screen.getByTestId('publication-score-slot').props.style)).toEqual(slotBefore);
    expect(openInAppBrowser).not.toHaveBeenCalled();

    const report = screen.getByTestId('publication-reading-report');
    expect(report.props.accessibilityRole).toBe('link');
    expect(report.props.accessibilityLabel).toBe('Full report on mera.news');
    await fireEvent.press(report);
    expect(openInAppBrowser).toHaveBeenCalledWith(`https://mera.news/en/publications/${ID}`);

    await fireEvent.press(screen.getByTestId('publication-reading-score'));
    expect(screen.queryByTestId('publication-criteria')).toBeNull();
});

it('a criterion the check did not rate is left out', async () => {
    await render(header({ ...ALL, ads: null, translation: null }));
    await fireEvent.press(screen.getByTestId('publication-reading-score'));
    expect(screen.getAllByTestId(/^publication-criterion-/).map((n) => n.props.testID)).toEqual([
        'publication-criterion-popups',
        'publication-criterion-paywall',
        'publication-criterion-structure',
    ]);
});

it.each([
    ['no criteria', null],
    ['none rated', { popups: null, ads: null, paywall: null, structure: null, translation: null }],
])('with %s the score line is the link to the report, as before', async (_name, criteria) => {
    await render(header(criteria));
    const line = screen.getByTestId('publication-reading-score');
    expect(line.props.accessibilityRole).toBe('link');
    expect(line.props.accessibilityHint).toBe('Opens the report on mera.news, in English.');
    await fireEvent.press(line);
    expect(openInAppBrowser).toHaveBeenCalledWith(`https://mera.news/en/publications/${ID}`);
    expect(screen.queryByTestId('publication-criteria')).toBeNull();
});
