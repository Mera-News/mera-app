// "I read" registers the floating Continue: off with no source picked, on after a pick.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import SourcesStep from '@/components/custom/onboarding/steps/SourcesStep';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
let action: ContinueAction | null = null;
const registry = { set: (next: ContinueAction | null) => { action = next; } };
const onDone = jest.fn();
const open = (sources: number) =>
    render(
        <GestureHandlerRootView>
            <ContinueContext.Provider value={registry}>
                <SourcesStep userId="user-1" counts={{ country: 'NL', follows: 3, facts: 3, sources }} news={NEWS} onDone={onDone} />
            </ContinueContext.Provider>
        </GestureHandlerRootView>,
    );

beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    onDone.mockClear();
});

it('Continue is off with no source picked', async () => {
    await open(0);
    expect(action?.enabled).toBe(false);
});

it('Continue is on after a pick and moves on', async () => {
    await open(1);
    expect(action?.enabled).toBe(true);
    action?.onPress();
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('the sentence reads "Publications I trust" with no big hint in the blank', async () => {
    await open(0);
    expect(screen.getByText('Publications I trust', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('onboarding-sources-field-input').props.placeholder).toBeUndefined();
});

describe('the starter list says it is only a few', () => {
    const source = (name: string) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' });
    const pub = { __typename: 'NewsPublisher', _id: 'p-alpha', name: 'Alpha Post', website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source('Alpha Post')] };
    const ANSWER = {
        newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [pub], pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } },
    };

    it('closed search: heading with the country and the search-all line; open: the can\'t-find line, no heading', async () => {
        server.use(mockGql('GetNewsPublishers', ANSWER));
        await open(0);
        expect(await screen.findByText('A few from the Netherlands', undefined, { timeout: 4000 })).toBeTruthy();
        expect(screen.getByText('Type a name to search every publication Mera News reads.')).toBeTruthy();
        expect(screen.queryByText(/Can't find a publication/)).toBeNull();
        await act(async () => {
            fireEvent.changeText(screen.getByTestId('onboarding-sources-field-input'), 'alp');
        });
        expect(screen.queryByText(/A few from/)).toBeNull();
        expect(screen.getByText(/Can't find a publication you read/)).toBeTruthy();
        expect(screen.queryByText(/Type a name to search/)).toBeNull();
    });
});
