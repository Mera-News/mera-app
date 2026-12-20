import ChatPopover from '@/components/custom/floating-chat/ChatPopover';
import MeraChatSession from '@/components/custom/floating-chat/MeraChatSession';
import { useChatPanelHold } from '@/lib/chat-session/use-chat-session';
import { prewarmCloudChat } from '@/lib/llm/prewarm';
import { useAiAccess } from '@/lib/stores/subscription-store';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * Absolute-fill overlay hosting ONLY the chat popover.
 *
 * The Mera button is NOT here: it is its own single host (MeraButtonHost),
 * mounted just before this one in app/logged-in/_layout.tsx so the chat panel
 * draws over it.
 *
 * The POPOVER stays app-level here so it remains the topmost popup (above every
 * card screen) and keeps a single conversation alive across navigations — both
 * of which a per-screen mount would break. `pointerEvents="box-none"` keeps the
 * underlying screens interactive; only the popover itself captures touches.
 */
/** One model ping per app open, from the launch effect below. */
let launchPinged = false;

const FloatingChatHost: React.FC = () => {
    const aiAccess = useAiAccess();
    const meraAi = useMeraAi();
    useChatPanelHold();

    // This overlay is the always-mounted, single-instance chat surface (mounted
    // once by app/logged-in/_layout), so this effect is the earliest point to
    // warm the cloud-chat path (attestation + JWT) ahead of the user ever opening the panel or tapping the
    // floating bubble. prewarmCloudChat is internally guarded (on-device
    // no-op, JWT-gated), and with no `ping` it sends no model call, so
    // re-firing this effect is cheap.
    //
    // The hook itself must still run unconditionally (React rules), so the
    // gate lives in the effect BODY rather than the hook call. Deliberately
    // the OPPOSITE polarity from the render gate below (`=== 'locked'`):
    // `aiAccess` starts 'unknown' for EVERY user including locked ones, so
    // gating on `!== 'locked'` would fire prewarm during that unknown window
    // and 403 server-side for a free-tier user. Waiting for a CONFIRMED
    // 'entitled' costs a subscriber nothing (still fires the moment
    // entitlement resolves) and keeps a locked user's token request off the
    // wire entirely.
    //
    // KEEP THE `!== 'entitled'` POLARITY. The host below now renders in EVERY
    // state including 'locked', so this line is the only thing keeping a
    // free-tier user's attestation + JWT request off the wire. `aiAccess`
    // starts 'unknown' for every user, so the intuitive-looking
    // `!== 'locked'` would prewarm during that window and 403 for a free-tier
    // user. There is deliberately no matching early return below any more;
    // the two are not meant to agree.
    //
    // The first firing also pings the model once (and refreshes the routing
    // table, which a ping alone skips), so the first chat turn after an app
    // open does not meet a cold model. A later firing warms the two fetches only.
    useEffect(() => {
        if (aiAccess !== 'entitled') return;
        // Free (Mera AI off) never opens the chat: no attestation, no JWT, no ping. The trial starting
        // flips this and warms then.
        if (meraAi === 'off') return;
        prewarmCloudChat(launchPinged ? {} : { ping: true, routing: true });
        launchPinged = true;
    }, [aiAccess, meraAi]);

    // Mera News Free renders the host too. It used to return null, which is
    // why a locked user's tap on any chat entry point did nothing at all —
    // there was no popover in the tree to open. The popup is now how the free
    // tier is explained (ChatSessionView picks a per-surface opener and
    // refuses to dispatch a turn), so it has to exist.

    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            {/* Always mounted — ChatPopover renders nothing while collapsed. */}
            <ChatPopover>
                <MeraChatSession />
            </ChatPopover>
        </View>
    );
};

export default FloatingChatHost;
