// A list screen names publications in the app language, rows not drawn yet included, and asks
// for no publication's own name: that is for an article's Show original alone.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';

import ReadingLogScreen from '@/components/custom/library/ReadingLogScreen';
import { recordPublicationVisit } from '@/lib/database/services/publication-visit-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import {
    useOriginalPublicationStore,
    usePublicationDisplayStore,
} from '@/lib/stores/publication-display-store';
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

const RAW = 'Asahi Shimbun';
const SHOWN = 'असाही शिंबुन';

beforeAll(initI18nEn);

it('What you opened asks for its names and shows them', async () => {
    useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map(), pending: new Set() });
    const request = jest.spyOn(usePublicationDisplayStore.getState(), 'request');
    const own = jest.spyOn(useOriginalPublicationStore.getState(), 'request');
    await recordPublicationVisit({ articleId: 'a1', publicationName: RAW, countryCode: 'JPN', languageCode: 'ja', pubDate: Date.now() - 3_600_000 });

    await render(<ReadingLogScreen initialDay={null} language={null} onBack={() => {}} />);

    await waitFor(() => expect(request).toHaveBeenCalledWith(RAW));
    await act(async () => usePublicationDisplayStore.setState({ names: { [RAW]: SHOWN } }));
    expect(screen.queryAllByText(new RegExp(SHOWN), { includeHiddenElements: true }).length).toBeGreaterThan(0);
    expect(own).not.toHaveBeenCalled();
});
