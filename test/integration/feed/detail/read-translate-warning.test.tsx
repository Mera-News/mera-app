// The translation warning under the read pills: shown when the reading check's translation score is
// under 75 and the article needs translating into the app language; it opens the publication's report.
// An article in a known language other than the app's reserves the line while the answer may come, so
// nothing below moves when it lands; any other article asks nothing.
// The criteria come over MSW through the real Apollo client; the app language is mocked.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import * as WebBrowser from 'expo-web-browser';
import ReadTranslateActions from '@/components/custom/news-detail/ReadTranslateActions';
import { WEBSITE_URL } from '@/lib/config/branding';
import { __resetPublicationProfileSession, type PublicationProfileKey } from '@/lib/publication-profile-service';
import { graphql, initI18nEn, mockGql, mockGqlError, server } from '@/test/helpers';

let mockAppLanguage = 'hi';
jest.mock('@/lib/stores/app-language-store', () => ({
    useAppLanguage: () => mockAppLanguage,
    useAppLanguageStore: { getState: () => ({ appLanguage: mockAppLanguage }) },
}));
jest.mock('@/lib/stores/publication-display-store', () => ({ useDisplayPublication: (name: string) => name }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));

const OP = 'PublicationReadingCriteria';
/** The reserve is hidden from accessibility, which the default queries skip. */
const HIDDEN_TOO = { includeHiddenElements: true };
const KEY: PublicationProfileKey = { rawName: 'De Tijd', countryCode: 'NLD' };
let sent = 0;

const criteria = (readingCriteria: Record<string, number | null> | null, held?: Promise<void>) =>
    server.use(
        // Counted first, then answered: MSW tries handlers in the order given.
        graphql.operation(({ operationName }) => {
            if (operationName === OP) sent += 1;
            return undefined;
        }),
        mockGql(OP, async () => {
            await held;
            return {
                publicationProfile: {
                    __typename: 'PublicationProfile',
                    newsPublisherId: 'pub-nl',
                    readingCriteria: readingCriteria && { __typename: 'PublicationReadingCriteria', popups: 100, ads: 100, paywall: 100, structure: 100, ...readingCriteria },
                },
            };
        }),
    );

/** Renders the block and waits until the criteria request, if one is expected, has been answered. */
async function mount(sourceLanguage: string | null, requests = 1) {
    await render(
        <ReadTranslateActions
            articleUrl="https://example.nl/story"
            sourceLanguage={sourceLanguage}
            publicationName="De Tijd"
            onOpenUrl={jest.fn()}
            publicationKey={KEY}
        />,
    );
    if (requests) await waitFor(() => expect(sent).toBe(requests));
    await settle();
}

async function settle() {
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
}

beforeAll(initI18nEn);
beforeEach(() => {
    __resetPublicationProfileSession();
    jest.clearAllMocks();
    mockAppLanguage = 'hi';
    sent = 0;
});

describe('translation warning', () => {
    it('shows for a Dutch article read in Hindi when the site scores 0 for translation', async () => {
        criteria({ translation: 0 });
        await mount('nl');
        const link = screen.getByTestId('detail-translation-warning');
        expect(link.props.accessibilityRole).toBe('link');
        expect(link.props.accessibilityLabel).toBe('Parts of this site may stay untranslated.');
        expect(link.props.accessibilityHint).toBe('Opens the report on mera.news, in English.');
        // It sits last, under the read pill.
        expect(screen.getAllByRole(/button|link/).map((b) => b.props.testID)).toEqual([
            'detail-read-publisher',
            'detail-translation-warning',
        ]);
    });

    it('opens the report for the publisher the server resolved', async () => {
        criteria({ translation: 40 });
        await mount('nl');
        fireEvent.press(screen.getByTestId('detail-translation-warning'));
        expect((WebBrowser.openBrowserAsync as jest.Mock).mock.calls[0][0]).toBe(`${WEBSITE_URL}/hi/publications/pub-nl`);
    });

    it('is hidden, with nothing asked or reserved, for an article already in the app language', async () => {
        criteria({ translation: 0 });
        await mount('hi', 0);
        expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
        expect(screen.queryByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeNull();
        expect(sent).toBe(0);
    });

    it('is hidden, with nothing asked or reserved, for an article whose language is unknown', async () => {
        criteria({ translation: 0 });
        await mount(null, 0);
        expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
        expect(screen.queryByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeNull();
        expect(sent).toBe(0);
    });

    it('reserves its line while the answer is on its way, then fills it', async () => {
        let answer = () => {};
        criteria({ translation: 0 }, new Promise<void>((resolve) => (answer = resolve)));
        try {
            await mount('nl');
            expect(screen.getByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeTruthy();
            expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
        } finally {
            answer(); // a held request would hang the next tests' identical one
        }
        await waitFor(() => expect(screen.getByTestId('detail-translation-warning')).toBeTruthy());
        expect(screen.queryByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeNull();
    });

    it('keeps the reserved line blank when the site translates well, so nothing below moves', async () => {
        criteria({ translation: 80 });
        await mount('nl');
        expect(screen.getByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeTruthy();
        expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
    });

    it('is hidden for a site that translates well enough (80)', async () => {
        criteria({ translation: 80 });
        await mount('nl');
        expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
    });

    it('keeps the reserved line on the screen whose request finds the server without the field', async () => {
        server.use(
            graphql.operation(({ operationName }) => {
                if (operationName === OP) sent += 1;
                return undefined;
            }),
            mockGqlError(OP, 'GRAPHQL_VALIDATION_FAILED'),
        );
        await mount('nl');
        // The latch tripped after the line was drawn: removing it now would move everything below.
        expect(screen.getByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeTruthy();
        // A later screen in the same session knows the field is missing and reserves nothing (`screen` now
        // queries the new tree; an explicit unmount here hangs the next test's render).
        await mount('nl', 0);
        expect(screen.queryByTestId('detail-translation-warning-reserve', HIDDEN_TOO)).toBeNull();
        expect(sent).toBe(1);
    });

    it('is hidden when the publication has no rated check', async () => {
        criteria(null);
        await mount('nl');
        expect(screen.queryByTestId('detail-translation-warning')).toBeNull();
    });
});
