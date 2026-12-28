// "+ Follow a story" in the Stories header: the real StoriesPages, TabPages, strip, setup store and
// followed-story table. Faked: the list under the header (stories-page.test covers it; here it shows its top
// inset), the sheet opener, the setup band (observed) and the pager. Jest lays nothing out, so the wrap is
// read off the row's style and the taller header is a layout event.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import StoriesPages from '@/components/custom/tracked-stories/StoriesPages';
import i18n from '@/lib/i18n';
import ta from '@/lib/locales/ta.json';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { beginSetup, endSetup, setSetupStep } from '@/lib/setup/setup-store';
import { initI18nEn } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('expo-router', () => ({
    router: { push: () => undefined },
    useIsFocused: () => true,
    useFocusEffect: () => undefined,
    useNavigation: () => ({ isFocused: () => true }),
    useRoute: () => ({ key: 'stories-1' }),
}));
jest.mock('@/lib/navigation/resume-spot', () => ({ noteActivePage: () => undefined }));
jest.mock('@/components/custom/nav/PagePager', () => ({
    __esModule: true,
    default: ({ renderPanel }: { renderPanel: (i: number, active: boolean) => React.ReactNode }) => renderPanel(0, true),
}));
jest.mock('@/components/custom/tracked-stories/TrackedStoriesScreen', () => function ListInset({ headerHeight }: { headerHeight: number }) {
    const { Text } = require('react-native');
    return <Text testID="list-inset">{headerHeight}</Text>;
});
const mockOpen = jest.fn();
jest.mock('@/components/custom/sheets/sheet-store', () => ({ openFollowSheet: () => mockOpen() }));
const mockBand = jest.fn();
jest.mock('@/components/custom/setup/use-setup-band', () => ({
    useReportSetupBand: (active: boolean) => {
        mockBand(active);
        return {};
    },
}));

beforeAll(initI18nEn);
beforeEach(() => {
    mockOpen.mockClear();
    mockBand.mockClear();
});
afterEach(async () => {
    await act(async () => endSetup());
    await settleWrites();
});

it('sits in the header beside the title and opens the sheet', async () => {
    await render(<StoriesPages />);
    expect(screen.getByTestId('page-strip-title')).toHaveTextContent('Stories');
    await fireEvent.press(screen.getByTestId('stories-follow-story'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockBand).not.toHaveBeenCalledWith(true);
});

it('in a long language drops under the title, whole, and the list starts under the taller header', async () => {
    i18n.addResourceBundle('ta', 'translation', ta, true, true);
    await i18n.changeLanguage('ta');
    try {
        await render(<StoriesPages />);
        const row = StyleSheet.flatten(screen.getByTestId('page-strip').props.style);
        expect(row).toMatchObject({ flexWrap: 'wrap' });
        expect(row.height).toBeUndefined();
        const label = screen.getByText(ta.meraHints.stories.follow);
        expect(label.props.numberOfLines).toBeUndefined();
        expect(label.props.adjustsFontSizeToFit).toBeUndefined();
        await fireEvent(screen.getByTestId('stories-pages-header'), 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 154 } },
        });
        await waitFor(() => expect(screen.getByTestId('list-inset')).toHaveTextContent('154'));
    } finally {
        await i18n.changeLanguage('en');
    }
});

it('in setup, on the follow step with nothing followed, it is live and the bright thing', async () => {
    beginSetup('user-1');
    setSetupStep('follow');
    await render(<StoriesPages />);
    // Not hidden from a screen reader, and it takes a touch.
    await fireEvent.press(screen.getByTestId('stories-follow-story'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockBand).toHaveBeenLastCalledWith(true));
    await act(async () => void (await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Port strike' })));
    await waitFor(() => expect(mockBand).toHaveBeenLastCalledWith(false));
});
