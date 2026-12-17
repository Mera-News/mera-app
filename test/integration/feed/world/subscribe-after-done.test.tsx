// Done then Yes at the real seam: Done writes the Preferred boost, Yes subscribes and takes the boost back,
// so a Subscribed publication sorts x2, never x3.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { commitExploreDraft, initialDraft, toggleFollow } from '@/components/custom/explore/explore-setup-draft';
import { followPublication } from '@/components/custom/publication-preferences/follow-publication';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { findByPublisherId } from '@/lib/database/services/user-publication-subscription-service';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

// The sheet's frame: shows while visible; closing reports onClosed at once (the real one waits for the slide).
jest.mock('@/components/custom/sheets/TallSheet', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    function TallSheet({ visible, onClose, onClosed, footer, testID, children }: any) {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onClosed?.();
            was.current = visible;
        }, [visible, onClosed]);
        if (!visible) return null;
        return R.createElement(
            View,
            { testID },
            children,
            footer,
            R.createElement(Pressable, { testID: 'scrim', onPress: onClose }, R.createElement(Text, null, 'x')),
        );
    }
    function SheetButton({ label, onPress, testID }: any) {
        return R.createElement(Pressable, { onPress, testID }, R.createElement(Text, null, label));
    }
    return { __esModule: true, default: TallSheet, SheetButton };
});

import SubscribeAskSheet from '@/components/custom/explore/SubscribeAskSheet';

const PUB = { publisherId: 'pub-1', rawName: 'Der Spiegel', countryCode: 'DEU' };
const NAMES = ['Der Spiegel', 'Spiegel Wirtschaft'];
let logs: ReturnType<typeof quietLogger>;
beforeAll(initI18nEn);
beforeEach(() => {
    logs = quietLogger();
    resetPublisherSourceNames();
    server.use(
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: {
                __typename: 'PublicationSourcesForPublisherResponse',
                publicationSources: NAMES.map((n, i) => ({ __typename: 'PublicationSource', _id: `s${i}`, publication_name: n })),
            },
        }),
    );
});
afterEach(async () => {
    await settleWrites();
    logs.restore();
});

it('Done then Yes leaves no boost row and one active subscription', async () => {
    const draft = toggleFollow(initialDraft([]), PUB, 'Der Spiegel', false);
    const noop = jest.fn(async () => {});
    const res = await commitExploreDraft(draft, { removeCountry: noop, addCountry: noop, follow: followPublication, unfollow: noop, saveOrder: jest.fn() });
    expect(await Promise.all(NAMES.map(getPreferenceKind))).toEqual(['boost', 'boost']);

    await render(<SubscribeAskSheet queue={res.followed.map((f) => ({ pub: f.pub, label: f.label, pref: f.pref }))} onDone={() => {}} />);
    await fireEvent.press(screen.getByTestId('explore-subscribe-ask-yes'));
    await waitFor(async () => expect((await findByPublisherId('pub-1'))?.status).toBe('active'));
    await waitFor(async () => expect(await Promise.all(NAMES.map(getPreferenceKind))).toEqual(['none', 'none']));
});

it('a muted publication followed in Explore and answered Yes ends unmuted, not muted again', async () => {
    const { setSourcePrefFromUi } = jest.requireActual('@/lib/database/services/publication-pref-ui-actions');
    const muted = await setSourcePrefFromUi({ kind: 'publisher', names: NAMES }, 'muted');
    await muted.commitPurge?.();
    expect(await Promise.all(NAMES.map(getPreferenceKind))).toEqual(['mute', 'mute']);

    const draft = toggleFollow(initialDraft([]), PUB, 'Der Spiegel', false);
    const noop = jest.fn(async () => {});
    const res = await commitExploreDraft(draft, { removeCountry: noop, addCountry: noop, follow: followPublication, unfollow: noop, saveOrder: jest.fn() });
    expect(await Promise.all(NAMES.map(getPreferenceKind))).toEqual(['boost', 'boost']);

    await render(<SubscribeAskSheet queue={res.followed.map((f) => ({ pub: f.pub, label: f.label, pref: f.pref }))} onDone={() => {}} />);
    await fireEvent.press(screen.getByTestId('explore-subscribe-ask-yes'));
    await waitFor(async () => expect((await findByPublisherId('pub-1'))?.status).toBe('active'));
    await settleWrites();
    expect(await Promise.all(NAMES.map(getPreferenceKind))).toEqual(['none', 'none']);
});
