// "+ Follow a story" in the Stories header: the real StoriesPages, TabPages, strip, setup store and
// followed-story table. Faked: the list under the header (stories-page.test covers it), the sheet opener,
// the setup band (observed), the pager and the collapsing header.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import StoriesPages from '@/components/custom/tracked-stories/StoriesPages';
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
jest.mock('@/lib/hooks/use-collapsible-header', () => ({
    useCollapsibleHeader: () => ({
        scrollHandler: () => {},
        headerStyle: {},
        onHeaderLayout: () => {},
        headerHeight: 0,
        reveal: () => {},
        resetScrollOrigin: () => {},
        hidden: { value: false },
    }),
}));
jest.mock('@/components/custom/nav/PagePager', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/tracked-stories/TrackedStoriesScreen', () => () => null);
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

it('sits in the header beside the title and opens the sheet, at one line', async () => {
    await render(<StoriesPages />);
    expect(screen.getByTestId('page-strip-title')).toHaveTextContent('Stories');
    await fireEvent.press(screen.getByTestId('stories-follow-story'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Follow a story').props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    expect(mockBand).not.toHaveBeenCalledWith(true);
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
