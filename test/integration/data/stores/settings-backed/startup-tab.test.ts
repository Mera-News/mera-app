// The launch-tab preference: lib/navigation/startup-tab.ts (read straight from
// the settings row, before any hydration) and startup-tab-store (the Display
// screen's picker). Replaces lib/navigation/__tests__/startup-tab.test.ts and
// lib/stores/__tests__/startup-tab-store.test.ts (both mocked setting-service).
import logger from '@/lib/logger';
import { addFact } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { STARTUP_TAB_SETTING_KEY, parseStartupTab, readStartupTab } from '@/lib/navigation/startup-tab';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useStartupTabStore } from '@/lib/stores/startup-tab-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import * as meraAi from '@/lib/subscription/use-mera-ai';
import { RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { placeDownloadedModel, resetFileSystem } from '@/test/helpers/fs';
import { installOnDeviceLlm } from '@/test/helpers/on-device-llm';
import { failNextWrite, failSettingRead, flush, persisted, resetStore, restoreFaults } from './support';

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    addBreadcrumb: jest.fn(),
  },
}));

jest.mock('expo-file-system', () => require('@/test/helpers/fs').fileSystemModule);
jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);

const KEY = STARTUP_TAB_SETTING_KEY;
const store = useStartupTabStore;

const free = () => useSubscriptionStore.setState({ serverTier: 'none' });

beforeEach(() => {
  resetStore(store);
  meraAi.resetMeraAi();
  useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
  useSubscriptionStore.getState().reset();
});
afterEach(() => restoreFaults());

describe('parseStartupTab', () => {
  it.each(['feed', 'stories', 'world', 'library', 'you'] as const)('accepts %s as-is', (tab) => {
    expect(parseStartupTab(tab)).toBe(tab);
  });

  // Older builds stored the old route names. Translated on read, never rewritten.
  it.each([
    ['for_you', 'feed'],
    ['around', 'world'],
  ] as const)('maps the pre-navx route %s to %s', (stored, tab) => {
    expect(parseStartupTab(stored)).toBe(tab);
  });

  it.each([null, undefined, '', 'dashboard', 'profile', 'bogus'])('falls back to feed for %p', (raw) => {
    // 'dashboard' is the user-facing label, 'profile' a page, not a tab.
    expect(parseStartupTab(raw)).toBe('feed');
  });
});

describe('readStartupTab (the cold-start router, before hydration)', () => {
  it.each([
    ['feed', 'feed'],
    ['world', 'world'],
    ['library', 'library'],
    ['stories', 'stories'],
    ['you', 'you'],
    ['for_you', 'feed'],
    ['around', 'world'],
  ])('stored %s opens the %s tab, with the store still unhydrated', async (stored, route) => {
    await setSetting(KEY, stored);
    expect(store.getState().hydrated).toBe(false);
    await expect(readStartupTab()).resolves.toBe(route);
  });

  it('opens World when nothing is stored and the reader has no facts and no topics', async () => {
    await expect(readStartupTab()).resolves.toBe('world');
  });

  it('defaults to feed when nothing is stored and the reader has a fact', async () => {
    await addFact('I follow Formula 1 racing');
    await expect(readStartupTab()).resolves.toBe('feed');
  });

  it('defaults to feed when nothing is stored and the reader has only a topic (a followed story)', async () => {
    await createTopics([{ text: 'gaza ceasefire', provenance: 'tracked', status: 'active', weight: 1 }]);
    await expect(readStartupTab()).resolves.toBe('feed');
  });

  it.each(['feed', 'library'])('an explicit pick of %s wins over a reader with nothing', async (tab) => {
    await setSetting(KEY, tab);
    await expect(readStartupTab()).resolves.toBe(tab);
  });

  it('fails safe to feed when the read throws', async () => {
    await setSetting(KEY, 'library');
    failSettingRead(KEY);
    await expect(readStartupTab()).resolves.toBe('feed');
  });

  it.each(['around', 'for_you'])('reads the old name %s without rewriting the row', async (old) => {
    await setSetting(KEY, old);
    await readStartupTab();
    await flush();
    expect(await getSetting(KEY)).toBe(old);
  });
});

describe('a Free reader', () => {
  it('opens Explore with no pick, with or without facts', async () => {
    free();
    await expect(readStartupTab()).resolves.toBe('world');
    await addFact('I follow Formula 1 racing');
    await expect(readStartupTab()).resolves.toBe('world');
  });

  it('is known from the stored last answer on a cold start', async () => {
    await setSetting('last_known_subscription_tier', 'none');
    await expect(readStartupTab()).resolves.toBe('world');
  });

  it.each(['feed', 'library'])('keeps a pick of %s', async (tab) => {
    free();
    await setSetting(KEY, tab);
    await expect(readStartupTab()).resolves.toBe(tab);
  });

  it('has access settled when the read resolves, and still opens the pick', async () => {
    await setSetting(KEY, 'library');
    await setSetting('last_known_subscription_tier', 'none');
    expect(meraAi.getMeraAi()).toBe('unknown');
    await expect(readStartupTab()).resolves.toBe('library');
    expect(meraAi.getMeraAi()).toBe('off');
  });

  it('keeps the pick when the access read rejects', async () => {
    await setSetting(KEY, 'library');
    const spy = jest.spyOn(meraAi, 'hydrateMeraAi').mockRejectedValueOnce(new Error('boom'));
    await expect(readStartupTab()).resolves.toBe('library');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('keeps the pick, access unknown, when the access row is unreadable', async () => {
    await setSetting(KEY, 'library');
    await setSetting('last_known_subscription_tier', 'none');
    failSettingRead('last_known_subscription_tier');
    await expect(readStartupTab()).resolves.toBe('library');
    expect(meraAi.getMeraAi()).toBe('unknown');
  });

  it('opens on For You with On this phone, from the stored rows alone', async () => {
    resetFileSystem();
    installOnDeviceLlm();
    placeDownloadedModel(RELEVANCE_MODEL.modelId);
    await setSetting('last_known_subscription_tier', 'none');
    await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
    await addFact('I follow Formula 1 racing');
    await expect(readStartupTab()).resolves.toBe('feed');
    await store.getState().hydrate();
    expect(store.getState().startupTab).toBe('feed');
  });

  it('is shown Explore by the picker, and a pick persists', async () => {
    free();
    await store.getState().hydrate();
    expect(store.getState()).toMatchObject({ startupTab: 'world', hydrated: true });

    store.getState().setStartupTab('feed');
    expect(await persisted(KEY)).toBe('feed');
    resetStore(store);
    await store.getState().hydrate();
    expect(store.getState().startupTab).toBe('feed');
  });

  it('a pick made while hydrate is still reading is not overwritten', async () => {
    free();
    const hydrating = store.getState().hydrate();
    store.getState().setStartupTab('feed');
    await hydrating;
    expect(store.getState()).toMatchObject({ startupTab: 'feed', hydrated: true });
  });
});

describe('a reader with Mera AI on', () => {
  it('opens For you with no pick', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual' });
    await addFact('I follow Formula 1 racing');
    await expect(readStartupTab()).resolves.toBe('feed');
  });
});

describe('useStartupTabStore', () => {
  it('starts at the default (feed), unhydrated', () => {
    expect(store.getState()).toMatchObject({ startupTab: 'feed', hydrated: false });
  });

  it.each(['library', 'world'] as const)('setStartupTab(%s) applies at once, persists, and survives a rehydrate', async (tab) => {
    store.getState().setStartupTab(tab);
    expect(store.getState().startupTab).toBe(tab);
    expect(await persisted(KEY)).toBe(tab);

    resetStore(store);
    await store.getState().hydrate();
    expect(store.getState()).toMatchObject({ startupTab: tab, hydrated: true });
    // The router reads the same row the picker wrote.
    await expect(readStartupTab()).resolves.toBe(tab);
  });

  it('translates an old stored route name on hydrate and leaves the row as it was', async () => {
    await setSetting(KEY, 'around');
    await store.getState().hydrate();
    expect(store.getState().startupTab).toBe('world');
    await flush();
    expect(await getSetting(KEY)).toBe('around');
  });

  it('falls back to the default on no row', async () => {
    store.setState({ startupTab: 'world' });
    await store.getState().hydrate();
    expect(store.getState()).toMatchObject({ startupTab: 'feed', hydrated: true });
  });

  it('falls back to the default on a garbage or removed value', async () => {
    await setSetting(KEY, 'bogus');
    await store.getState().hydrate();
    expect(store.getState().startupTab).toBe('feed');
  });

  it('a failed read leaves the default, still hydrates and reports', async () => {
    const err = new Error('db crash');
    failSettingRead(KEY, err);
    await expect(store.getState().hydrate()).resolves.toBeUndefined();
    expect(store.getState()).toMatchObject({ startupTab: 'feed', hydrated: true });
    expect(logger.captureException).toHaveBeenCalledWith(err, expect.objectContaining({ tags: { store: 'startup-tab-store' } }));
  });

  it('a failed write is reported without reverting the choice', async () => {
    const err = new Error('persist fail');
    failNextWrite(err);
    store.getState().setStartupTab('world');
    await flush();
    expect(store.getState().startupTab).toBe('world');
    expect(logger.captureException).toHaveBeenCalledWith(err, expect.objectContaining({ tags: { store: 'startup-tab-store' } }));
  });

  it('reset returns to the default, unhydrated (clearAllStores relies on this)', () => {
    store.setState({ startupTab: 'world', hydrated: true });
    store.getState().reset();
    expect(store.getState()).toMatchObject({ startupTab: 'feed', hydrated: false });
  });
});
