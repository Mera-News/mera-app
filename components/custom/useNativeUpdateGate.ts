import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';

import { isVersionOlder } from '@/lib/algorithms/version-compare';
import { AppVersionService, type AppVersionInfo } from '@/lib/app-version-service';
import { FORCE_UPDATE_CHECK_IN_DEV } from '@/lib/config/endpoints';
import logger from '@/lib/logger';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { isTransientNetworkError } from '@/lib/algorithms/transient-error';
import { getAppVersion } from '@/lib/version';

type GateStatus = 'checking' | 'allowed' | 'blocked';

// The server's last answer. A device value, like the theme: it survives an account switch.
const STORAGE_KEY = 'app_version_info';

// Fail-open backstop for a storage read that never returns. Nothing waits on the network.
const READ_TIMEOUT_MS = 1000;

const isTooOld = (info: AppVersionInfo) =>
    !!info.minSupportedVersion && isVersionOlder(getAppVersion(), info.minSupportedVersion);

/** The stored answer, or null when there is none or it cannot be trusted. */
async function readStored(): Promise<AppVersionInfo | null> {
    try {
        const value = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? 'null');
        if (typeof value?.minSupportedVersion !== 'string') return null;
        return {
            minSupportedVersion: value.minSupportedVersion,
            storeUrl: typeof value.storeUrl === 'string' ? value.storeUrl : null,
        };
    } catch {
        return null;
    }
}

/**
 * NativeUpdateGate's version check: the gate status and the store URL the blocked screen opens.
 * The stored answer decides what opens; the server is asked in the background.
 */
export function useNativeUpdateGate() {
    const skip =
        (__DEV__ && !FORCE_UPDATE_CHECK_IN_DEV) ||
        (Platform.OS !== 'ios' && Platform.OS !== 'android');

    const [status, setStatus] = useState<GateStatus>(skip ? 'allowed' : 'checking');
    const [storeUrl, setStoreUrl] = useState<string | null>(null);
    // Whether something has already decided (allowed/blocked), so a late storage read is ignored.
    const settledRef = useRef(skip);
    // Set only when the SERVER says too old: from then on no more queries or state updates. A block
    // from the stored answer is still re-checked, or a floor lowered since would block for ever.
    const blockedRef = useRef(false);

    const settle = useCallback((next: GateStatus, url: string | null = null) => {
        settledRef.current = true;
        setStoreUrl(url);
        setStatus(next);
    }, []);

    const checkVersion = useCallback(async () => {
        if (blockedRef.current) return;
        try {
            const info = await AppVersionService.getVersionInfo();
            // No answer changes nothing.
            if (!info || blockedRef.current) return;
            AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(info)).catch(() => undefined);
            if (isTooOld(info)) {
                blockedRef.current = true;
                settle('blocked', info.storeUrl);
                // Hard-stop all background work for the rest of this session.
                AppScheduler.suspend();
                return;
            }
            settle('allowed');
        } catch (error) {
            // The stored answer stands.
            if (!isTransientNetworkError(error)) {
                logger.captureException(error as Error, {
                    tags: { component: 'NativeUpdateGate', method: 'checkVersion' },
                });
            }
        }
    }, [settle]);

    useEffect(() => {
        if (skip) return;

        readStored().then((stored) => {
            if (settledRef.current) return;
            if (stored && isTooOld(stored)) settle('blocked', stored.storeUrl);
            else settle('allowed');
        });
        checkVersion();

        const timer = setTimeout(() => {
            if (!settledRef.current) settle('allowed');
        }, READ_TIMEOUT_MS);

        const handleAppStateChange = (state: AppStateStatus) => {
            if (state === 'active') checkVersion();
        };
        const subscription = AppState.addEventListener('change', handleAppStateChange);

        return () => {
            clearTimeout(timer);
            subscription.remove();
        };
    }, [skip, checkVersion, settle]);

    return { status, storeUrl };
}

export type { GateStatus };
