// The follow and sources steps at their seam. Follow: the model calls and the story writers are faked at
// the screen's seam (flow/deps), so this covers what the screen decides to write. Sources: the real
// search and row writers on the in-memory database, the server faked at GraphQL.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import SourcesStep from '@/components/custom/onboarding/steps/SourcesStep';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

// The story writers are the real ones (the chips are drawn from the stored follows), observed here.
const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
const mockState = { completions: null as unknown };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        followOnboardingStory: (s: { label: string; searchText: string }) => {
            mockFollow(s);
            return actual.followOnboardingStory(s);
        },
        deleteTrackedStoryById: (id: string) => {
            mockUnfollow(id);
            return actual.deleteTrackedStoryById(id);
        },
        useOnboardingSuggest: (run: { name: string }, input: unknown) =>
            input && run.name === 'completeFollow'
                ? { data: mockState.completions, loading: false, skipped: false }
                : run.name === 'suggestFollowHints'
                  ? { data: ['Dutch housing market'], loading: false, skipped: false }
                  : { data: null, loading: false, skipped: true },
    };
});

const COUNTS = { country: 'NL', follows: 0, facts: 0, sources: 0 };
const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => ['A headline'] };
const mount = (Step: typeof FollowStep) =>
    render(
        <GestureHandlerRootView>
            <Step userId="user-1" counts={COUNTS} news={NEWS} onDone={jest.fn()} />
        </GestureHandlerRootView>,
    );

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    mockFollow.mockClear();
    mockUnfollow.mockClear();
    mockState.completions = null;
});

describe('follow step', () => {
    it('shows Mera’s line and the hint, and hides the line once the reader types', async () => {
        await mount(FollowStep);
        expect(screen.getByText(/Pick 3 stories to follow/)).toBeTruthy();
        expect(screen.getByDisplayValue('')).toBeTruthy();
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'F1');
        await waitFor(() => expect(screen.queryByText(/Pick 3 stories to follow/)).toBeNull());
    });

    it('offline, the typed row alone follows on a tap and its chip can be removed', async () => {
        await mount(FollowStep);
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula 1');
        const row = screen.getByTestId('onboarding-follow-suggestions-formula 1');
        expect(row.props.accessibilityRole).toBe('checkbox');
        await fireEvent.press(row);
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1', searchText: 'Formula 1' }));
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-formula 1').props.accessibilityState.checked).toBe(true));
        const chips = screen.getByTestId('onboarding-follow-chips');
        expect(within(chips).getByText('Formula 1')).toBeTruthy();

        await fireEvent.press(within(chips).getByLabelText('Remove Formula 1'));
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.queryByLabelText('Remove Formula 1')).toBeNull());
    });

    it('Mera’s completions are a multi-select list; a second tap on a checked row unfollows', async () => {
        mockState.completions = [
            { label: 'Formula 1', search: 'Formula 1', own: true },
            { label: 'Formula 1 calendar', search: 'Formula 1 race calendar' },
        ];
        await mount(FollowStep);
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Formula');
        await fireEvent.press(await screen.findByTestId('onboarding-follow-suggestions-formula 1 race calendar'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledWith({ label: 'Formula 1 calendar', searchText: 'Formula 1 race calendar' }));
        await waitFor(() => expect(screen.getByTestId('onboarding-follow-suggestions-formula 1 race calendar').props.accessibilityState.checked).toBe(true));
        await fireEvent.press(screen.getByTestId('onboarding-follow-suggestions-formula 1'));
        await waitFor(() => expect(mockFollow).toHaveBeenCalledTimes(2));
        await fireEvent.press(screen.getByTestId('onboarding-follow-suggestions-formula 1 race calendar'));
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledTimes(1));
    });

    it('a resume shows the follows made before it, as chips and as checked rows', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await mount(FollowStep);
        await waitFor(() => expect(within(screen.getByTestId('onboarding-follow-chips')).getByText('Dutch elections')).toBeTruthy());
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), 'Dutch elections');
        expect(screen.getByTestId('onboarding-follow-suggestions-dutch elections').props.accessibilityState.checked).toBe(true);
    });
});

const hit = {
    __typename: 'PublisherSearchHit',
    _id: 'pub-1',
    name: 'Der Spiegel',
    website_url: 'https://spiegel.de',
    country_code: 'DEU',
    country_name: 'Germany',
    subscription_uri: null,
    matchingSources: [],
};

describe('sources step', () => {
    beforeEach(() => {
        resetPublisherSourceNames();
        server.use(
            mockGql('SearchPublishers', {
                searchPublishers: {
                    __typename: 'PublisherSearchResponse',
                    publishers: [hit],
                    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                },
            }),
            mockGql('PublicationSourcesForNewsPublisher', {
                publicationSourcesForNewsPublisher: {
                    __typename: 'PublicationSourcesForPublisherResponse',
                    publicationSources: [{ __typename: 'PublicationSource', _id: 's1', publication_name: 'Der Spiegel' }],
                },
            }),
        );
    });

    it('shows no dropdown until the reader types, then a star picks the publication as a chip', async () => {
        await mount(SourcesStep);
        expect(screen.getByText(/Can't find a publication you read/)).toBeTruthy();
        expect(screen.queryByTestId('onboarding-sources-dropdown')).toBeNull();

        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'spiegel');
        });
        const star = await screen.findByTestId('sources-hit-pub-1-star', undefined, { timeout: 4000 });
        await act(async () => {
            await fireEvent.press(star);
        });
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Der Spiegel')).toBe('boost'));
        expect(await screen.findByLabelText('Remove Der Spiegel')).toBeTruthy();
    });
});
