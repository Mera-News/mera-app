// View original: one button per screen that shows its headlines and publication names as published,
// only while something on it is translated, and off again when the screen is left.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import HistoryScreen from '@/components/custom/library/HistoryScreen';
import ReadingLogScreen from '@/components/custom/library/ReadingLogScreen';
import StatsPage from '@/components/custom/library/StatsPage';
import {
    OriginalToggle,
    OriginalViewContext,
    useOriginalView,
    usePublicationName,
} from '@/components/custom/original-view/OriginalView';
import PersonaAuditScreen from '@/components/custom/persona-audit/PersonaAuditScreen';
import StatsShareModal from '@/components/custom/share-stats/StatsShareModal';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { recordPublicationVisit } from '@/lib/database/services/publication-visit-service';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import {
    useOriginalPublicationStore,
    usePublicationDisplayStore,
} from '@/lib/stores/publication-display-store';
import type { ReadingStats, StatsCardId } from '@/lib/stats/reading-stats';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => {
    const Link = ({ children }: { children: React.ReactElement }) => children;
    Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
    const nav = jest.requireActual('expo-router/react-navigation');
    return {
        __esModule: true,
        Link,
        router: { push: () => {}, back: () => {}, canGoBack: () => true },
        useRouter: () => ({ push: () => {} }),
        useFocusEffect: () => {},
        useIsFocused: nav.useIsFocused,
        useNavigation: nav.useNavigation,
        useRoute: nav.useRoute,
    };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});

const RAW = 'Asahi Shimbun';
const SHOWN = 'असाही शिंबुन';
const OWN = '朝日新聞';
const ORIGINAL_HEADLINE = '港の橋が再開';
const HINDI_HEADLINE = 'बंदरगाह का पुल फिर खुला';

beforeAll(initI18nEn);
beforeEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map(), pending: new Set() });
    usePublicationDisplayStore.setState({ names: { [RAW]: SHOWN } });
    useOriginalPublicationStore.setState({ names: { [RAW]: OWN } });
});

const hidden = { includeHiddenElements: true };
const has = (text: string | RegExp) => screen.queryAllByText(text, hidden).length > 0;
const press = () => act(async () => void fireEvent.press(screen.getByTestId('original-toggle')));
const visit = () => recordPublicationVisit({ articleId: 'a1', publicationName: RAW, countryCode: 'JPN', languageCode: 'ja', pubDate: Date.now() - 3_600_000 });

function Name() {
    return <Text>{usePublicationName(RAW)}</Text>;
}
function Screen({ active = true, translated = true }: { readonly active?: boolean; readonly translated?: boolean }) {
    const view = useOriginalView(active);
    return (
        <OriginalViewContext.Provider value={view}>
            <OriginalToggle />
            {translated ? (
                <>
                    <TranslatableDynamic text={HINDI_HEADLINE} originalText={ORIGINAL_HEADLINE} originalLanguage="ja" textLanguage="hi" />
                    <Name />
                </>
            ) : (
                <TranslatableDynamic text={HINDI_HEADLINE} originalText={HINDI_HEADLINE} originalLanguage="hi" />
            )}
        </OriginalViewContext.Provider>
    );
}

describe('the view', () => {
    it('switches headlines and names, and is off again once the screen is left', async () => {
        const view = await render(<Screen />);
        expect(has(HINDI_HEADLINE) && has(SHOWN)).toBe(true);

        await press();
        expect(has(ORIGINAL_HEADLINE) && has(OWN)).toBe(true);
        expect(has(HINDI_HEADLINE) || has(SHOWN)).toBe(false);
        expect(screen.getByText('Show translation')).toBeTruthy();

        await view.rerender(<Screen active={false} />);
        await view.rerender(<Screen />);
        expect(has(HINDI_HEADLINE) && has(SHOWN)).toBe(true);
        expect(screen.getByText('Show original')).toBeTruthy();
    });

    it('has no button with nothing translated, or during setup', async () => {
        const view = await render(<Screen translated={false} />);
        expect(screen.queryByTestId('original-toggle')).toBeNull();

        beginSetup('fixture');
        await view.rerender(<Screen />);
        expect(screen.queryByTestId('original-toggle')).toBeNull();
        await act(async () => endSetup());
        expect(screen.getByTestId('original-toggle')).toBeTruthy();
    });
});

describe('the Library screens', () => {
    it('History shows each publication as it names itself', async () => {
        await visit();
        await render(<HistoryScreen country={null} onBack={() => {}} />);
        await waitFor(() => expect(screen.getByTestId(`history-row-${RAW}`)).toBeTruthy());
        expect(has(SHOWN)).toBe(true);
        await press();
        expect(has(OWN)).toBe(true);
        expect(has(SHOWN)).toBe(false);
    });

    it('What you opened asks for its names, and switches them', async () => {
        usePublicationDisplayStore.setState({ names: {} });
        const request = jest.spyOn(usePublicationDisplayStore.getState(), 'request');
        await visit();
        await render(<ReadingLogScreen initialDay={null} language={null} onBack={() => {}} />);
        await waitFor(() => expect(request).toHaveBeenCalledWith(RAW));
        await act(async () => usePublicationDisplayStore.setState({ names: { [RAW]: SHOWN } }));
        expect(has(new RegExp(SHOWN))).toBe(true);
        await press();
        expect(has(new RegExp(OWN))).toBe(true);
        request.mockRestore();
    });

    it('the Activity page switches Most opened', async () => {
        await visit();
        await render(<StatsPage active headerHeight={0} listEndPadding={0} />);
        await waitFor(() => expect(screen.getByTestId('stat-tile-top')).toBeTruthy());
        await press();
        expect(has(OWN)).toBe(true);
        expect(has(SHOWN)).toBe(false);
    });

    it('the share card, preview and export alike, follows its own button', async () => {
        const stats = { topPublications: [{ publicationName: RAW, countryCode: 'JPN', visitCount: 3 }] } as unknown as ReadingStats;
        await render(
            <StatsShareModal open onClose={() => {}} groups={[['top']] as StatsCardId[][]} stats={stats} box={{ top: 100, bottom: 80, meraBottom: 20 }} />,
        );
        expect(has(SHOWN)).toBe(true);
        await press();
        expect(has(OWN)).toBe(true);
        expect(has(SHOWN)).toBe(false);
    });
});

it('the list of changes has the button only when a publication row is translated', async () => {
    await render(<PersonaAuditScreen onBack={() => {}} />);
    await act(async () => {});
    expect(screen.queryByTestId('original-toggle')).toBeNull();
});
