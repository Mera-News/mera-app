import { useCurrentSurfaceStore } from '@/components/custom/nav/current-surface';
import { Appear } from '@/components/ui/appear';
import { HStack } from '@/components/ui/hstack';
import { AlertCircleIcon, Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import {
    probeInternetReachable,
    useIsConnected,
    useIsNetworkHealthy,
    useNetworkStore,
} from '@/lib/stores/network-store';
import { usePathname } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Delay before the band paints. A brief blip — a tunnel, a handover, one slow
 * request — must not flash a warning at the user.
 */
export const SHOW_DELAY_MS = 2_000;
/** The band lies over the header, Back and the tabs, so it goes again; the Feed's status line keeps saying it. */
export const SHOWN_MS = 6_000;
/** Gap under the status bar, and between the band and a toast below it. */
const GAP = 8;

/**
 * Global connectivity band.
 *
 * Covers three UNHEALTHY states, forked into three messages — this used to be
 * ONE message for all of them (the user's own framing was that the
 * distinction didn't matter: "the user can even have airplane mode on or can
 * be in a terrible network — doesn't matter"), but that framing conflated two
 * genuinely different problems with different fixes: the user's own network
 * versus Mera being down. Blaming Mera for a captive portal (or the reverse)
 * sends the user to fix the wrong thing. The three:
 *   - device offline           (NetInfo `isConnected: false`) → user's device
 *   - link up, internet down   (neutral probe fails — captive portal / DNS
 *                                hijack) → user's network, NOT Mera
 *   - internet fine, Mera down (server unreachable, or merely slow) → Mera
 *
 * The middle state is the genuinely NEW information here: `isConnected` alone
 * cannot tell "there is a link" apart from "that link actually reaches the
 * open internet" — see `probeInternetReachable()` in network-store.ts.
 *
 * Not dismissible: it clears itself after `SHOWN_MS`, or the instant
 * connectivity returns.
 *
 * Mounted once at the root layout so it covers /login and /pin-lock too.
 */
const OfflineBanner: React.FC = () => {
    const { t } = useTranslation();
    const healthy = useIsNetworkHealthy();
    const isConnected = useIsConnected();
    const internetReachable = useNetworkStore((s) => s.internetReachable);
    const [visible, setVisible] = useState(false);
    const insets = useSafeAreaInsets();
    const [height, setHeight] = useState(0);

    // Tells the toast deck where it may start.
    useEffect(() => {
        useCurrentSurfaceStore.setState({ bannerBottom: visible && height ? insets.top + GAP + height + GAP : 0 });
        return () => useCurrentSurfaceStore.setState({ bannerBottom: 0 });
    }, [visible, height, insets.top]);

    useEffect(() => {
        // Asymmetric on purpose: delayed show, hide AT ONCE on recovery (a short
        // fade, no delay). Lingering on a "we can't connect" message while the feed is
        // visibly loading is worse than never having shown it.
        if (healthy) {
            setVisible(false);
            return;
        }
        const shows = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
        const goes = setTimeout(() => setVisible(false), SHOW_DELAY_MS + SHOWN_MS);
        return () => {
            clearTimeout(shows);
            clearTimeout(goes);
        };
    }, [healthy]);

    // Disambiguate WHY, once per unhealthy episode. A confirmed-offline device
    // already has its answer (`isConnected === false`) and isn't worth a round
    // trip. Anything else that's still unhealthy but HAS a link — server
    // unreachable, or merely slow — is exactly the case the neutral probe
    // exists for: without it, a captive portal / DNS hijack reads identically
    // to "Mera is down" and would tell the user to fix the wrong thing. Keyed
    // on `isConnected` too (not just `healthy`) so a device that reconnects
    // mid-episode gets a fresh verdict instead of reusing a stale one from
    // before it dropped.
    useEffect(() => {
        if (healthy || !isConnected) return;
        void probeInternetReachable();
    }, [healthy, isConnected]);

    const messageKey = !isConnected
        ? 'common.offlineBannerOffline'
        : !internetReachable
            ? 'common.offlineBannerInternetDown'
            : 'common.offlineBannerServerDown';
    // The leaving band keeps the message it showed: the stores already read healthy by then.
    const [shownKey, setShownKey] = useState<typeof messageKey>(messageKey);
    if (visible && shownKey !== messageKey) setShownKey(messageKey);

    return (
        // Purely informational — must never swallow a pull-to-refresh
        // starting underneath it.
        <Appear show={visible} pointerEvents="none">
            <HStack
                testID="offline-banner"
                onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
                className="items-center bg-surface border border-line rounded-lg px-3 py-2"
                space="sm"
                pointerEvents="none"
            >
                <Icon as={AlertCircleIcon} size="sm" className="text-warning-400" />
                <Text size="sm" className="flex-1 text-warning-400">
                    {t(shownKey)}
                </Text>
            </HStack>
        </Appear>
    );
};

/**
 * Absolutely-positioned host for the band, mounted once by the root layout.
 *
 * The insets hook lives HERE rather than in the root layout so that layout gains
 * no new subscription — a re-render of this slot can never re-render the route
 * tree above it.
 */
export const OfflineBannerSlot: React.FC = () => {
    const insets = useSafeAreaInsets();
    // The browser says offline in its own status line; this band would sit over its top bar.
    if (usePathname().startsWith('/logged-in/browser')) return null;
    return (
        <View
            testID="offline-banner-slot"
            pointerEvents="box-none"
            style={{
                position: 'absolute',
                top: insets.top + GAP,
                left: 16,
                right: 16,
                zIndex: 20,
            }}
        >
            <OfflineBanner />
        </View>
    );
};

export default OfflineBanner;
