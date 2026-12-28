// Publication names as the reader sees them: the Settings switch, the original name beside an
// original title, and the places that used to draw or match the stored name.
import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { ArticleSuggestionContainer } from '@/components/custom/ArticleSuggestionContainer';
import DisplaySettingsScreen from '@/components/custom/config-mera/DisplaySettingsScreen';
import ReadTranslateActions from '@/components/custom/news-detail/ReadTranslateActions';
import { usePublicationMatches } from '@/components/custom/onboarding/flow/use-publication-matches';
import SubscribeConfirmDialog from '@/components/custom/publication-preferences/SubscribeConfirmDialog';
import StatFigure from '@/components/custom/share-stats/stat-figures';
import { getSetting } from '@/lib/database/services/setting-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useOriginalPublicationNamesStore } from '@/lib/stores/original-publication-names-store';
import {
    useOriginalPublicationStore,
    usePublicationDisplayStore,
} from '@/lib/stores/publication-display-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/logger', () => ({
    __esModule: true,
    default: { captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));
jest.mock('expo-router', () => ({
    router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
    useRouter: () => ({ push: jest.fn() }),
    useFocusEffect: () => {},
}));
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
// The gluestack modal draws through a portal this file has no provider for.
jest.mock('@/components/ui/modal', () => {
    const pass = ({ children }: { children?: React.ReactNode }) => children ?? null;
    return { Modal: pass, ModalBackdrop: () => null, ModalContent: pass, ModalHeader: pass, ModalBody: pass, ModalFooter: pass };
});
jest.mock('@/lib/source-service', () => ({
    __esModule: true,
    default: { searchPublishers: jest.fn(async () => ({ publishers: [] })) },
}));
const mockOutlet = { id: 'p1', name: 'Dainik Bhaskar', countryCode: 'IND' };
const mockOutlets = [mockOutlet];
jest.mock('@/components/custom/onboarding/flow/use-outlets', () => ({
    useOutlets: () => ({ outlets: mockOutlets, all: mockOutlets, loading: false, failed: false, retry: () => {} }),
}));

const RAW = 'Dainik Bhaskar';
const SHOWN = 'Dainik Bhaskar, Shown';
const ORIGINAL = 'दैनिक भास्कर';

beforeAll(initI18nEn);
beforeEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map(), pending: new Set() });
    usePublicationDisplayStore.setState({ names: { [RAW]: SHOWN } });
    useOriginalPublicationStore.setState({ names: { [RAW]: ORIGINAL } });
});

it('names the publication as it names itself while the original title is up', async () => {
    const article = {
        _id: 'a0000000000000000000000a',
        title_en_internal_only: 'English headline',
        title: 'हिन्दी शीर्षक',
        original_language_code: 'hi',
        publicationSource: { publication_name: RAW, country_code: 'IND' },
    } as never;
    const onTitle = jest.fn();
    await render(<ArticleSuggestionContainer variant="screen" article={article} onTitleDisplayChange={onTitle} />);
    expect(screen.getByLabelText(`About ${SHOWN}`)).toBeTruthy();

    await act(async () => void fireEvent.press(screen.getByText('Show original')));
    expect(screen.getByLabelText(`About ${ORIGINAL}`)).toBeTruthy();
    expect(screen.queryByLabelText(`About ${SHOWN}`)).toBeNull();
    expect(onTitle).toHaveBeenLastCalledWith(expect.objectContaining({ toggledToOriginal: true }));

    await act(async () => void fireEvent.press(screen.getByText('Show translation')));
    expect(screen.getByLabelText(`About ${SHOWN}`)).toBeTruthy();
    expect(onTitle).toHaveBeenLastCalledWith(expect.objectContaining({ toggledToOriginal: false }));
});

it('the read button follows the title', async () => {
    const props = { articleUrl: 'https://example.com/a', sourceLanguage: 'hi', publicationName: RAW, onOpenUrl: () => {} };
    const view = await render(<ReadTranslateActions {...props} />);
    expect(screen.getByTestId('detail-read-publisher').props.accessibilityLabel).toContain(SHOWN);
    await view.rerender(<ReadTranslateActions {...props} originalName />);
    expect(screen.getByTestId('detail-read-publisher').props.accessibilityLabel).toContain(ORIGINAL);
});

it('Settings > Display turns original names on and keeps it on the device', async () => {
    await render(<DisplaySettingsScreen onBack={() => {}} />);
    expect(screen.getByText('Original publication names')).toBeTruthy();
    expect(screen.getByTestId('original-publication-names-switch').props.value).toBe(false);

    await act(async () => void fireEvent(screen.getByTestId('original-publication-names-switch'), 'valueChange', true));

    expect(useOriginalPublicationNamesStore.getState().originalNames).toBe(true);
    await waitFor(async () => expect(await getSetting('original_publication_names')).toBe('1'));
});

it('the subscribe question and the shared figure use the shown name', async () => {
    const view = await render(<SubscribeConfirmDialog publisherName={RAW} onYes={() => {}} onNo={() => {}} onDismiss={() => {}} />);
    expect(JSON.stringify(screen.toJSON())).toContain(SHOWN);
    await view.unmount();

    const stats = { topPublications: [{ publicationName: RAW, countryCode: 'IND', visitCount: 3 }] } as never;
    await render(<StatFigure id="top" stats={stats} variant="image" />);
    expect(screen.getByText(SHOWN)).toBeTruthy();
});

it('a publication is found, and named in full, by the name on screen', async () => {
    const { result } = await renderHook(() => usePublicationMatches(SHOWN, 'IND', () => false));
    expect(result.current.rows).toEqual([mockOutlet]);
    expect(result.current.isNamed(mockOutlet)).toBe(true);
    expect(result.current.shownName(mockOutlet)).toBe(SHOWN);
});
