// Android Back on a tab's root goes to the tab the app opened on, and leaves the app from there.
// The navigator can't say that (its only choices are the first tab or a visit history), so the tabs
// run with backBehavior 'none' and this does the jump.

import { router, useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import { isSetupOn, useSetupOn } from '@/lib/setup/setup-store';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { getMeraAi } from '@/lib/subscription/use-mera-ai';

import { tabRoute, type TabId } from './page-registry';

export function useOpeningTabBack(): void {
    // Without 'index': ['logged-in', 'app_container', <tab>] is a tab's root.
    const segments = (useSegments() as string[]).filter((s) => s !== 'index');
    const tab = segments[1] === 'app_container' ? (segments[2] as TabId | undefined) : undefined;
    const atRoot = segments.length === 3;
    const now = useRef({ tab, atRoot });
    // Setup moves the tabs itself: the app opens, for Back, on the tab setup leaves the reader on.
    const setup = useSetupOn();
    const opening = useRef(setup ? undefined : tab);
    useEffect(() => {
        now.current = { tab, atRoot };
        if (!setup) opening.current ??= tab;
    });
    // Subscribed once: handlers added later (a selection mode, the browser) keep answering first.
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            const { tab: current, atRoot: root } = now.current;
            // In setup Back is its host's. A pushed screen, in a tab or over the tabs, pops as usual.
            if (isSetupOn() || !current || !root) return false;
            const chat = useFloatingChatStore.getState();
            if (chat.isExpanded) {
                chat.collapse();
                return true;
            }
            // Never a locked For You, whatever access was when the app opened.
            const target = opening.current === 'feed' && getMeraAi() === 'off' ? 'world' : opening.current;
            if (!target || target === current) return false;
            router.navigate(tabRoute(target));
            return true;
        });
        return () => sub.remove();
    }, []);
}
