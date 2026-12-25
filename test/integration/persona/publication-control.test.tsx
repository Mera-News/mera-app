// The publication page's one preference dropdown at its seams. The control: four options (Subscribed only
// with a publisher id or a subscription), each with its colour, its spoken name and the inherited line.
// The moves: usePublicationPage's feedChoice / setFeedChoice under renderHookInScreen with the real hooks,
// writers and in-memory database, the catalogue at MSW. A stored Fewer reads as No preference.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import PublicationFeedControl from '@/components/custom/publication-page/PublicationFeedControl';
import { usePublicationPref } from '@/components/custom/publication-page/publication-data';
import { usePublicationPage } from '@/components/custom/publication-page/usePublicationPage';
import { __resetPublisherOrderSupport } from '@/lib/article-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { getSetting } from '@/lib/database/services/setting-service';
import { getPreferenceKind, setPreferenceKind, setScopePreferenceKind } from '@/lib/database/services/publication-preference-service';
import { __resetPublicationProfileSession } from '@/lib/publication-profile-service';
import { currentColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, mockGqlError, renderHookInScreen, server } from '@/test/helpers';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';
import { articleFixtures } from '@/test/mock-backend/fixtures/articles';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const [PUB] = articleFixtures.publications;
const NAMES = ['Der Spiegel', 'Spiegel Wirtschaft'];

let logs: ReturnType<typeof quietLogger>;
let undoToast: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    logs = quietLogger();
    resetPublisherSourceNames();
    __resetPublisherOrderSupport();
    __resetPublicationProfileSession();
    undoToast = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
    jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
    logs.restore();
});

const openMenu = (options: readonly string[] = ['none', 'muted', 'prioritised']) => openChoiceMenu('publication-pref', options);
/** Opens the chip's menu and picks an option. */
const pick = async (option: string) => {
    await openMenu();
    await act(async () => {
        await fireEvent.press(screen.getByTestId(`publication-pref-${option}`));
    });
    await settleWrites();
};

describe('the dropdown', () => {
    const onChange = jest.fn();
    beforeEach(() => onChange.mockClear());

    it('starts at No preference and offers the four choices, each in its colour', async () => {
        await render(<PublicationFeedControl choice="none" displayName="Der Spiegel" canSubscribe onChange={onChange} />);
        const chip = screen.getByTestId('publication-pref-toggle');
        expect(chip.props.accessibilityLabel).toBe('Your preference for Der Spiegel: No preference');
        await openMenu(['none', 'muted', 'prioritised', 'subscribed']);
        for (const o of ['none', 'muted', 'prioritised', 'subscribed']) expect(screen.getByTestId(`publication-pref-${o}`)).toBeTruthy();
        expect(screen.getByTestId('publication-pref-muted').props.accessibilityLabel).toBe(
            'Your preference for Der Spiegel: Not preferred. Hides its articles from your feed',
        );
        const c = currentColors();
        const ink = (label: string) => screen.getByText(label, { includeHiddenElements: true }).props.style;
        expect(ink('Not preferred')).toEqual(expect.arrayContaining([expect.objectContaining({ color: c.negative })]));
        expect(ink('Preferred')).toEqual(expect.arrayContaining([expect.objectContaining({ color: c.positive })]));
        expect(ink('Subscribed')).toEqual(expect.arrayContaining([expect.objectContaining({ color: c.warning })]));
        await act(async () => {
            await fireEvent.press(screen.getByTestId('publication-pref-subscribed'));
        });
        expect(onChange).toHaveBeenCalledWith('subscribed');
    });

    it('without a publisher id there is no Subscribed choice', async () => {
        await render(<PublicationFeedControl choice="none" canSubscribe={false} onChange={onChange} />);
        await openMenu();
        expect(screen.queryByTestId('publication-pref-subscribed')).toBeNull();
    });

    it('an inherited star reads Preferred in grey and says where it comes from', async () => {
        await render(<PublicationFeedControl choice="prioritised" inheritedFrom="Germany" displayName="Der Spiegel" canSubscribe onChange={onChange} />);
        expect(screen.getByTestId('publication-pref-toggle').props.accessibilityLabel).toBe(
            'Your preference for Der Spiegel: Preferred, Included with Germany',
        );
        expect(screen.getByText('Included with Germany')).toBeTruthy();
        const label = screen.getByText('Preferred', { includeHiddenElements: true });
        expect(label.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: currentColors().ink3 })]));
    });
});

describe('the moves (usePublicationPage)', () => {
    const open = async () => {
        const page = await renderHookInScreen(() => usePublicationPage({ publisherId: PUB.publisherId, order: 'NEWEST', focused: true }));
        await waitFor(() => expect(page.result.current.state).toBe('ready'));
        await waitFor(() => expect(page.result.current.pref.names).toEqual([PUB.name]));
        await waitFor(() => expect(page.result.current.subscribeBusy).toBe(false));
        return page;
    };
    type Page = Awaited<ReturnType<typeof open>>;
    const choose = async (page: Page, next: Parameters<Page['result']['current']['setFeedChoice']>[0]) => {
        let help = false;
        await act(async () => {
            help = page.result.current.setFeedChoice(next);
        });
        await settleWrites();
        return help;
    };

    it('Preferred writes a star on the publication; a stored Fewer reads as No preference', async () => {
        await setPreferenceKind(PUB.name, 'deprioritize', 'user');
        const page = await open();
        expect(page.result.current.feedChoice).toBe('none');
        await choose(page, 'prioritised');
        await waitFor(async () => expect(await getPreferenceKind(PUB.name)).toBe('boost'));
        await waitFor(() => expect(page.result.current.feedChoice).toBe('prioritised'));
    });

    it('a star taken off before the tabs were ever stored still leaves the tab', async () => {
        await setPreferenceKind(PUB.name, 'boost', 'user');
        await choose(await open(), 'none');
        await waitFor(async () => expect(await getPreferenceKind(PUB.name)).toBe('none'));
        expect(await getSetting('explore_publications')).toContain(PUB.name);
    });

    it('a new star there adds no tab', async () => {
        await choose(await open(), 'prioritised');
        await waitFor(async () => expect(await getPreferenceKind(PUB.name)).toBe('boost'));
        expect(await getSetting('explore_publications')).toBe('[]');
    });

    it('Not preferred shows Undo with an onClosed for the purge', async () => {
        const page = await open();
        await choose(page, 'muted');
        await waitFor(async () => expect(await getPreferenceKind(PUB.name)).toBe('mute'));
        expect(undoToast).toHaveBeenCalledTimes(1);
        expect(typeof undoToast.mock.calls[0][0].onClosed).toBe('function');
    });

    it('Subscribed clears a mute and adds the subscription with no Preferred row; No preference removes it', async () => {
        await setPreferenceKind(PUB.name, 'mute', 'user');
        const page = await open();
        await waitFor(() => expect(page.result.current.feedChoice).toBe('muted'));
        await choose(page, 'subscribed');
        await waitFor(() => expect(page.result.current.feedChoice).toBe('subscribed'));
        await waitFor(async () => expect(await getPreferenceKind(PUB.name)).toBe('none'));
        await waitFor(() => expect(page.result.current.subscribeBusy).toBe(false));

        await choose(page, 'none');
        await waitFor(() => expect(page.result.current.subscribed).toBe(false));
        expect(page.result.current.feedChoice).toBe('none');
        expect(await getPreferenceKind(PUB.name)).toBe('none');
    });

    it('No preference over a star inherited from a country writes nothing and asks for the help', async () => {
        await setScopePreferenceKind({ scopeKind: 'country', scopeValue: 'NLD' }, 'boost', 'Netherlands', 'user');
        const page = await open();
        await waitFor(() => expect(page.result.current.feedChoice).toBe('prioritised'));
        expect(await choose(page, 'none')).toBe(true);
        expect(await getPreferenceKind(PUB.name)).toBe('none');
    });
});

describe('a pick before the profile has answered', () => {
    // The page mounts knowing one name; the full set arrives with the profile.
    const Cold: React.FC = () => {
        const pref = usePublicationPref({ publisherId: 'pub-1', rawName: 'Der Spiegel' });
        return (
            <PublicationFeedControl
                choice={pref.muted ? 'muted' : pref.level === 'prioritised' ? 'prioritised' : 'none'}
                canSubscribe={false}
                busy={pref.busy || pref.names.length === 0}
                onChange={(next) => next !== 'subscribed' && pref.change(next)}
            />
        );
    };
    const kinds = () => Promise.all(NAMES.map(getPreferenceKind));
    const ready = () => waitFor(() => expect(screen.getByTestId('publication-pref-toggle').props.accessibilityState).toMatchObject({ disabled: false }));

    it('still writes every name', async () => {
        server.use(
            mockGql('PublicationSourcesForNewsPublisher', {
                publicationSourcesForNewsPublisher: {
                    __typename: 'PublicationSourcesForPublisherResponse',
                    publicationSources: NAMES.map((publication_name, i) => ({ __typename: 'PublicationSource', _id: `s${i}`, publication_name })),
                },
            }),
        );
        await render(<Cold />);
        await ready();
        await pick('prioritised');
        await waitFor(async () => expect(await kinds()).toEqual(['boost', 'boost']));
    });

    it('refuses the write when the names cannot be fetched', async () => {
        server.use(mockGqlError('PublicationSourcesForNewsPublisher', 'down'));
        await render(<Cold />);
        await ready();
        await pick('prioritised');
        await waitFor(() => expect(toastManager.showInfo).toHaveBeenCalledWith("Couldn't save that. Try again."));
        expect(await kinds()).toEqual(['none', 'none']);
    });
});
