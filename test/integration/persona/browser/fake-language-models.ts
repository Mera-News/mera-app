// A stand-in for lib/translation/language-models at its edge: a real zustand store with scripted codes.
import { create } from 'zustand';

type State = 'onPhone' | 'getting' | 'missing';

export const fakeModels = {
    store: create<{ states: Record<string, State>; bulk: boolean }>(() => ({ states: {}, bulk: false })),
    mlKit: true,
    codes: ['nl', 'en', 'de', 'fr', 'zh'],
    required: ['nl', 'en'],
    getAllModels: jest.fn(),
    getModel: jest.fn(async (_c: string) => true),
    deleteModel: jest.fn(async (_c: string) => undefined),
    reset(states: Record<string, State> = {}) {
        this.mlKit = true;
        this.store.setState({ states, bulk: false });
        this.getAllModels.mockClear();
        this.getModel.mockClear();
        this.deleteModel.mockClear();
    },
};

export const fakeLanguageModelsModule = () => ({
    useLanguageModels: fakeModels.store,
    usesMlKit: () => fakeModels.mlKit,
    mlkitCodeOf: (c: string) => c.split('-')[0],
    allModelCodes: () => fakeModels.codes,
    requiredModels: () => fakeModels.required,
    missingDownloadBytes: () => fakeModels.codes.filter((c) => fakeModels.store.getState().states[c] !== 'onPhone').length * 30_000_000,
    refreshModels: async () => undefined,
    getAllModels: (...a: unknown[]) => fakeModels.getAllModels(...a),
    getModel: (c: string) => fakeModels.getModel(c),
    deleteModel: (c: string) => fakeModels.deleteModel(c),
});
