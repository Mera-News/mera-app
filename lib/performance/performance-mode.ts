// Lite mode: ONE switch for every optional visual cost (animated backdrop,
// looping scenes, card arrival motion, decorative logo loops), replacing the
// separate "Static background" setting.
//
// The friction it removes: the system-check screen has to tell a reader, in
// one line, how the app will run on their phone, and Settings has to let them
// change that in one place. A per-effect switch cannot answer either.
//
// DEVICE-LEVEL, NOT ACCOUNT-LEVEL. The override lives in AsyncStorage, not the
// WatermelonDB `settings` table: an account switch runs `unsafeResetDatabase`,
// which would silently re-derive a reader's explicit choice on a phone that
// did not change. `lib/security/local-wipe.ts` removes only its own named
// AsyncStorage keys, so this one survives a wipe by design.
//
// The default is re-derived from the device on every launch, so only an
// explicit choice is ever stored.

import AsyncStorage from '@react-native-async-storage/async-storage';

export type PerformanceMode = 'full' | 'lite';
/** What is stored. `auto` is internal only: "the reader never flipped the
 *  switch, follow the phone". The UI is a plain On/Off switch; the owner
 *  ruled an "Automatic" choice too hard to understand. */
export type PerformanceOverride = 'auto' | PerformanceMode;

export const PERFORMANCE_OVERRIDE_KEY = 'performance_mode_override';

/**
 * Below this much RAM an Android phone or an iPad runs Lite by default. RAM is the only static signal there:
 * `expo-device` exposes no CPU or GPU, and its Android `deviceYearClass` tops out at 2016.
 */
export const LITE_BELOW_BYTES = 6 * 1024 * 1024 * 1024;

/**
 * "iPhone14,x" is the iPhone 13 line (and the third SE, same chip), which runs Full well (owner's own phone).
 * An iPhone goes by model, not RAM: the 13 has the same 4 GB as the much slower XS.
 * shortcut: the 12 line is untested, so it stays Lite; lower this once one has been tried.
 */
export const FULL_FROM_IPHONE_MAJOR = 14;

/** `null` or a non-positive reading means "couldn't determine", which must NOT
 *  read as a weak phone: an unknown device keeps the designed look. */
export function classifyDevice(totalMemory: number | null | undefined, modelId?: string | null): PerformanceMode {
    const iphone = modelId?.match(/^iPhone(\d+),/);
    if (iphone) return Number(iphone[1]) >= FULL_FROM_IPHONE_MAJOR ? 'full' : 'lite';
    return typeof totalMemory === 'number' && totalMemory > 0 && totalMemory < LITE_BELOW_BYTES ? 'lite' : 'full';
}

export function resolvePerformanceMode(override: PerformanceOverride, deviceMode: PerformanceMode): PerformanceMode {
    return override === 'auto' ? deviceMode : override;
}

function isOverride(value: unknown): value is PerformanceOverride {
    return value === 'auto' || value === 'full' || value === 'lite';
}

export async function readPerformanceOverride(): Promise<PerformanceOverride | null> {
    const raw = await AsyncStorage.getItem(PERFORMANCE_OVERRIDE_KEY);
    return isOverride(raw) ? raw : null;
}

export async function writePerformanceOverride(value: PerformanceOverride): Promise<void> {
    await AsyncStorage.setItem(PERFORMANCE_OVERRIDE_KEY, value);
}

/**
 * The old "Static background" row stored '1' (static) or '0' (animated) in the
 * `settings` table. An explicit choice there maps onto the new switch once;
 * no row means the reader never chose, which is `auto`.
 */
export function overrideFromLegacyStaticGradient(raw: string | null): PerformanceOverride {
    if (raw === '1') return 'lite';
    if (raw === '0') return 'full';
    return 'auto';
}
