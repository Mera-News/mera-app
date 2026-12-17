// Following a publication at its seam: the real services on the in-memory database, the catalogue faked at
// GraphQL. Followed is Preferred under every name; unfollow also cancels Subscribed; Undo restores both,
// compare-and-set.
import {
    followPublication,
    isFollowed,
    removeExplorePageWithUndo,
    unfollowPublication,
} from '@/components/custom/publication-preferences/follow-publication';
import { getPreferenceKind, setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { findByPublisherId, upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import i18n from '@/lib/i18n';
import { usePageOrderStore } from '@/lib/navigation/page-order';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

const PUB = { publisherId: 'pub-1', rawName: 'Der Spiegel', countryCode: 'DEU' };
const NAMES = ['Der Spiegel', 'Spiegel Wirtschaft'];
const kinds = () => Promise.all(NAMES.map(getPreferenceKind));
const status = async () => (await findByPublisherId('pub-1'))?.status;
const subscribe = () =>
    upsertSubscription({ publisherId: 'pub-1', publisherName: 'Der Spiegel', countryCode: 'DEU', subscriptionUri: 'https://x', sourceNames: NAMES });

let logs: ReturnType<typeof quietLogger>;
beforeAll(initI18nEn);
beforeEach(() => {
    logs = quietLogger();
    resetPublisherSourceNames();
    server.use(
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: {
                __typename: 'PublicationSourcesForPublisherResponse',
                publicationSources: [
                    { __typename: 'PublicationSource', _id: 's1', publication_name: 'Der Spiegel' },
                    { __typename: 'PublicationSource', _id: 's2', publication_name: 'Spiegel Wirtschaft' },
                ],
            },
        }),
    );
});
afterEach(async () => {
    await settleWrites();
    logs.restore();
});

describe('follow and unfollow a publication', () => {
    it('isFollowed: Preferred or Subscribed', () => {
        expect(isFollowed('prioritised', false)).toBe(true);
        expect(isFollowed('none', true)).toBe(true);
        expect(isFollowed('muted', false)).toBe(false);
        expect(isFollowed('none', false)).toBe(false);
    });

    it('follow writes a boost under every name', async () => {
        expect((await followPublication(PUB)).applied).toBe(true);
        expect(await kinds()).toEqual(['boost', 'boost']);
    });

    it('unfollow of a subscribed publication retires the boosts AND cancels the subscription; undo restores both', async () => {
        await followPublication(PUB);
        await subscribe();
        const res = await unfollowPublication(PUB);
        expect(res.applied).toBe(true);
        expect(await kinds()).toEqual(['none', 'none']);
        expect(await status()).toBe('cancelled');
        expect(await res.undo()).toBe(true);
        expect(await kinds()).toEqual(['boost', 'boost']);
        expect(await status()).toBe('active');
        expect((await findByPublisherId('pub-1'))?.subscriptionUri).toBe('https://x');
    });

    it('undo after a newer change is refused and restores nothing', async () => {
        await followPublication(PUB);
        await subscribe();
        const res = await unfollowPublication(PUB);
        await setPreferenceKind('Der Spiegel', 'mute');
        await setPreferenceKind('Spiegel Wirtschaft', 'mute');
        expect(await res.undo()).toBe(false);
        expect(await kinds()).toEqual(['mute', 'mute']);
        expect(await status()).toBe('cancelled');
    });

    it('the chip × unfollows, leaves the stored order, and its toast Undo puts both back', async () => {
        await followPublication(PUB);
        usePageOrderStore.setState({ stored: ['world', 'pub:pub-1', 'country:DE'] });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        const ports = { removeCountry: jest.fn(async () => undefined), addCountry: jest.fn(async () => undefined) };
        await removeExplorePageWithUndo({ kind: 'publication', id: 'pub:pub-1', pub: PUB }, 'Der Spiegel', i18n.t, ports);
        expect(await kinds()).toEqual(['none', 'none']);
        expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:DE']);
        const opts = toast.mock.calls[0][0];
        expect(opts.title).toBe('Removed Der Spiegel from Explore');
        expect(opts.undoTestID).toBe('explore-remove-undo');
        expect(await opts.onUndo()).toBe(true);
        expect(await kinds()).toEqual(['boost', 'boost']);
        expect(usePageOrderStore.getState().stored).toEqual(['world', 'pub:pub-1', 'country:DE']);
        expect(ports.removeCountry).not.toHaveBeenCalled();
        toast.mockRestore();
    });

    it('a country chip × removes the country and Undo adds it back', async () => {
        usePageOrderStore.setState({ stored: ['world', 'country:DE'] });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        const ports = { removeCountry: jest.fn(async () => undefined), addCountry: jest.fn(async () => undefined) };
        await removeExplorePageWithUndo({ kind: 'country', id: 'country:DE', alpha2: 'DE' }, 'Germany', i18n.t, ports);
        expect(ports.removeCountry).toHaveBeenCalledWith('DE');
        expect(usePageOrderStore.getState().stored).toEqual(['world']);
        expect(await toast.mock.calls[0][0].onUndo()).toBe(true);
        expect(ports.addCountry).toHaveBeenCalledWith('DE');
        expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:DE']);
        toast.mockRestore();
    });
});
