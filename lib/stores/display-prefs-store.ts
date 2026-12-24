import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import * as Device from 'expo-device';
import logger from '@/lib/logger';
import {
  classifyDevice,
  overrideFromLegacyStaticGradient,
  readPerformanceOverride,
  resolvePerformanceMode,
  writePerformanceOverride,
  type PerformanceMode,
  type PerformanceOverride,
} from '@/lib/performance/performance-mode';

/** The old "Static background" row. Read once to carry an explicit choice over
 *  into Lite mode, then deleted. */
const LEGACY_STATIC_GRADIENT_KEY = 'static_gradient';

/** The Mera button's look ('light' | 'dark'). DEVICE-level AsyncStorage like
 *  Lite mode and the theme, so an account switch keeps it. Absent: the button
 *  follows the theme as it always did. */
export const MERA_BUTTON_LOOK_KEY = 'mera_button_look';
export type MeraButtonLook = 'light' | 'dark';

interface DisplayPrefsState {
    /**
     * Lite mode (lib/performance/performance-mode.ts): the animated backdrop,
     * looping scenes, card arrival motion and decorative logo loops all render
     * as a still frame. Read this, never the device class: it already folds in
     * the reader's own choice.
     */
    liteMode: boolean;
    /** What this phone gets when the reader has not chosen. */
    deviceMode: PerformanceMode;
    /** The reader's choice; `auto` follows `deviceMode`. */
    performanceOverride: PerformanceOverride;
    /** The reader's Mera button look; null follows the theme. */
    meraButtonLook: MeraButtonLook | null;
    hydrated: boolean;
    hydrate: () => Promise<void>;
    setPerformanceOverride: (value: PerformanceOverride) => void;
    setMeraButtonLook: (value: MeraButtonLook) => void;
}

// Derived synchronously at module load: the device's RAM and model are constants, so
// a Lite phone never paints one animated frame while hydration is in flight.
const initialDeviceMode = classifyDevice(Device.totalMemory, Device.modelId as string | null);

export const useDisplayPrefsStore = create<DisplayPrefsState>()((set, get) => ({
    liteMode: initialDeviceMode === 'lite',
    deviceMode: initialDeviceMode,
    performanceOverride: 'auto',
    meraButtonLook: null,
    hydrated: false,

    hydrate: async () => {
        const deviceMode = classifyDevice(Device.totalMemory, Device.modelId as string | null);
        try {
            let override = await readPerformanceOverride();
            if (override === null) {
                // First launch on this version: carry an explicit "Static
                // background" choice over. No row means the reader never chose.
                // Required lazily: MeraLogo reads this store, and a module-level
                // import would pull the database into every card's import graph
                // (a card suite then dies on initializeJSI). Not `import()`:
                // that splits a chunk the dev client cannot load in --no-dev.
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                const { getSetting, deleteSetting } = require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');
                const legacy = await getSetting(LEGACY_STATIC_GRADIENT_KEY).catch(() => null);
                override = overrideFromLegacyStaticGradient(legacy);
                await writePerformanceOverride(override);
                if (legacy !== null) await deleteSetting(LEGACY_STATIC_GRADIENT_KEY).catch(() => undefined);
            }
            set({
                deviceMode,
                performanceOverride: override,
                liteMode: resolvePerformanceMode(override, deviceMode) === 'lite',
                hydrated: true,
            });
        } catch (err) {
            logger.captureException(err, { tags: { store: 'display-prefs-store' } });
            set({ deviceMode, liteMode: resolvePerformanceMode(get().performanceOverride, deviceMode) === 'lite', hydrated: true });
        }
        // The Mera button's look. A missing or unreadable one keeps the theme's.
        const look = await AsyncStorage.getItem(MERA_BUTTON_LOOK_KEY).catch(() => null);
        if (look === 'light' || look === 'dark') set({ meraButtonLook: look });
    },

    setMeraButtonLook: (value) => {
        set({ meraButtonLook: value });
        AsyncStorage.setItem(MERA_BUTTON_LOOK_KEY, value).catch((err) =>
            logger.captureException(err, { tags: { store: 'display-prefs-store' } }),
        );
    },

    setPerformanceOverride: (value) => {
        set({ performanceOverride: value, liteMode: resolvePerformanceMode(value, get().deviceMode) === 'lite' });
        writePerformanceOverride(value).catch((err) =>
            logger.captureException(err, { tags: { store: 'display-prefs-store' } }),
        );
    },
}));
