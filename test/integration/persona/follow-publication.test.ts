// Following a publication at its seam: the real services on the in-memory database, the catalogue faked at
// GraphQL. Starred is Preferred under every name; unstar also cancels Subscribed; Undo restores both,
// compare-and-set. The star and Explore's tab are two things: each cell reads the other side back.
import {
    followPublication,
    followWithTab,
    isFollowed,
    removeExplorePageWithUndo,
    unfollowPublication,
} from '@/components/custom/publication-preferences/follow-publication';
import { commitExploreDraft, initialDraft, removePage } from '@/components/custom/explore/explore-setup-draft';
import { getPreferenceKind, setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { findByPublisherId, upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import * as tabService from '@/lib/explore/publication-tabs';
import { getSetting } from '@/lib/database/services/setting-service';
import i18n from '@/lib/i18n';
import { usePageOrderStore } from '@/lib/navigation/page-order';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

const PUB = { publisherId: 'pub-1', rawName: 'Der Spiegel', countryCode: 'DEU' };
const NAMES = ['Der Spiegel', 'Spiegel Wirtschaft'];
const kinds = () => Promise.all(NAMES.map(getPreferenceKind));
const status = async () => (await findByPublisherId('pub-1'))?.status;
const tabIds = async (): Promise<string[]> =>
    JSON.parse((await getSetting('explore_publications')) ?? '[]').map((e: { publisherId: string }) => e.publisherId);
const other = { publisherId: 'pub-2', rawName: 'NOS' };
const ports = () => ({ removeCountry: jest.fn(async () => undefined), addCountry: jest.fn(async () => undefined) });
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

    it('the star changes and the tab stays, or never appears', async () => {
        await followPublication(PUB);
        expect(await tabIds()).toEqual([]);
        await tabService.addPublicationTab(PUB);
        await unfollowPublication(PUB);
        expect(await tabIds()).toEqual(['pub-1']);
    });

    it('a star taken away before the tabs were ever stored still leaves the tab', async () => {
        await setPreferenceKind('Der Spiegel', 'boost');
        await unfollowPublication(PUB);
        expect((await getSetting('explore_publications'))).toContain('Der Spiegel');
    });

    it('the chip × takes the tab only: star and subscription stay, and Undo puts it back in its place', async () => {
        await followPublication(PUB);
        await subscribe();
        await tabService.addPublicationTab(PUB);
        await tabService.addPublicationTab(other);
        usePageOrderStore.setState({ stored: ['world', 'pub:pub-1', 'country:DE', 'pub:pub-2'] });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        const p = ports();
        const shown = ['world', 'pub:pub-1', 'country:DE', 'pub:pub-2'] as const;
        await removeExplorePageWithUndo({ kind: 'publication', id: 'pub:pub-1', pub: PUB }, 'Der Spiegel', i18n.t, p, shown);
        expect(await tabIds()).toEqual(['pub-2']);
        expect(await kinds()).toEqual(['boost', 'boost']);
        expect(await status()).toBe('active');
        expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:DE', 'pub:pub-2']);
        const opts = toast.mock.calls[0][0];
        expect(opts.title).toBe('Removed Der Spiegel from Explore');
        expect(opts.undoTestID).toBe('explore-remove-undo');
        expect(await opts.onUndo()).toBe(true);
        expect((await tabIds()).sort()).toEqual(['pub-1', 'pub-2']);
        expect(usePageOrderStore.getState().stored).toEqual(shown);
        expect(p.removeCountry).not.toHaveBeenCalled();
        toast.mockRestore();
    });

    it.each([
        ['no order stored', null],
        ['an order older than the tab', ['world', 'country:DE']],
    ])('Undo puts a tab back where it was shown with %s', async (_name, stored) => {
        await tabService.addPublicationTab(PUB);
        await tabService.addPublicationTab(other);
        usePageOrderStore.setState({ stored });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        const shown = ['world', 'country:DE', 'pub:pub-1', 'pub:pub-2'];
        await removeExplorePageWithUndo({ kind: 'publication', id: 'pub:pub-1', pub: PUB }, 'Der Spiegel', i18n.t, ports(), shown);
        await toast.mock.calls[0][0].onUndo();
        expect(usePageOrderStore.getState().stored).toEqual(shown);
        toast.mockRestore();
    });

    it("the sheet's minus and + change tabs only, never a star", async () => {
        await setPreferenceKind('Der Spiegel', 'boost');
        await tabService.addPublicationTab(PUB);
        const page = { kind: 'publication' as const, id: 'pub:pub-1' as const, label: 'Der Spiegel', pub: PUB };
        const draft = removePage(initialDraft([page]), page.id);
        const writes = { ...ports(), removePlace: jest.fn(), addPlace: jest.fn(), addTab: tabService.addPublicationTab, removeTab: tabService.removePublicationTab, saveOrder: jest.fn() };
        await commitExploreDraft(draft, writes);
        expect(await tabIds()).toEqual([]);
        expect(await getPreferenceKind('Der Spiegel')).toBe('boost');
        await commitExploreDraft({ initial: [], pages: [{ ...page, id: 'pub:pub-2', pub: other }] }, writes);
        expect(await tabIds()).toEqual(['pub-2']);
        expect(await getPreferenceKind('NOS')).toBe('none');
    });

    it('Undo keeps a reorder made while the toast was up', async () => {
        await tabService.addPublicationTab(PUB);
        usePageOrderStore.setState({ stored: ['world', 'country:DE', 'pub:pub-1', 'country:NL'] });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        await removeExplorePageWithUndo({ kind: 'publication', id: 'pub:pub-1', pub: PUB }, 'Der Spiegel', i18n.t, ports(), []);
        usePageOrderStore.setState({ stored: ['country:NL', 'country:DE', 'world'] });
        await toast.mock.calls[0][0].onUndo();
        expect(usePageOrderStore.getState().stored).toEqual(['country:NL', 'country:DE', 'pub:pub-1', 'world']);
        toast.mockRestore();
    });

    it('followWithTab gives both, and its undo takes back both', async () => {
        const res = await followWithTab(PUB);
        expect(res.changed).toBe(true);
        expect([await kinds(), await tabIds()]).toEqual([['boost', 'boost'], ['pub-1']]);
        expect(await res.undo()).toBe(true);
        expect([await kinds(), await tabIds()]).toEqual([['none', 'none'], []]);
    });

    it('followWithTab with a tab that cannot be saved leaves no star', async () => {
        const fail = jest.spyOn(tabService, 'addPublicationTab').mockRejectedValueOnce(new Error('not saved'));
        await expect(followWithTab(PUB)).rejects.toThrow('not saved');
        expect(await kinds()).toEqual(['none', 'none']);
        fail.mockRestore();
    });

    it('a country chip × removes the country and Undo adds it back', async () => {
        usePageOrderStore.setState({ stored: ['world', 'country:DE'] });
        const toast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
        const ports = { removeCountry: jest.fn(async () => undefined), addCountry: jest.fn(async () => undefined) };
        await removeExplorePageWithUndo({ kind: 'country', id: 'country:DE', alpha2: 'DE' }, 'Germany', i18n.t, ports, ['world', 'country:DE']);
        expect(ports.removeCountry).toHaveBeenCalledWith('DE');
        expect(usePageOrderStore.getState().stored).toEqual(['world']);
        expect(await toast.mock.calls[0][0].onUndo()).toBe(true);
        expect(ports.addCountry).toHaveBeenCalledWith('DE');
        expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:DE']);
        toast.mockRestore();
    });
});
