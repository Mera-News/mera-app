import { NativeTabs } from 'expo-router/native-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { I18nManager, type ImageSourcePropType, Platform, View } from 'react-native';

import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import ModelDownloadBanner from '@/components/custom/ModelDownloadBanner';
import { setTabDot, useTabDot } from '@/components/custom/nav/current-surface';
import { useSetupBand, useSetupOn, useSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import { TAB_LABEL_KEYS, TAB_ORDER, type TabId } from '@/components/custom/nav/page-registry';
import { useOpeningTabBack } from '@/components/custom/nav/use-opening-tab-back';
import { useStoriesDot } from '@/components/custom/tracked-stories/use-stories-dot';
import { useStarredPublicationsSync } from '@/components/custom/cards/use-starred-publications-sync';
import { observeUnreadCount } from '@/lib/database/services/notification-service';
import { useChecksUnseen } from '@/lib/stores/fact-checks-store';
import { useFloatingChatShown } from '@/lib/stores/floating-chat-store';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { type ReactElement, useEffect, useState } from 'react';
import { useSegments } from 'expo-router';
import { useTranslation } from 'react-i18next';

// Foreground polling, AppState listening, and recoverCycle calls have moved
// to AppScheduler (lib/scheduler/AppScheduler.ts) and its registered tasks:
//   - feed-sync-task.ts   — syncs the feed on a 60-second cadence + foreground
//   - inference-recover-task.ts — calls recoverCycle on foreground

// Colours from the theme tokens: the open tab in ink, the others in ink3, the
// dot in the crimson signal (accentMark). Everything else (liquid glass on
// iOS 26, Material on Android) is left to the native appearance, no custom
// tabBarStyle.

const { Badge, Icon, Label, VectorIcon } = NativeTabs.Trigger;

type Glyph = 'newspaper' | 'format-list-bulleted' | 'public' | 'bookmark-border' | 'settings';
const GLYPHS: readonly Glyph[] = ['newspaper', 'format-list-bulleted', 'public', 'bookmark-border', 'settings'];
/** How long a question with no dim yet may still be about to show one. */
const DIM_WAIT_MS = 1_000;

/** Setup's closed tabs. Under the dim they stay symbols, which read as drawn. With no dim they need the grey
 *  baked into an image: iOS 26 paints every unpicked SF Symbol in the label colour, whatever iconColor says.
 *  The images are loaded ahead, so a swap never shows an empty place. */
function useFadedTabs(setup: boolean): { images: Partial<Record<Glyph, ImageSourcePropType>>; color: string } {
    const colors = useColors();
    const faint = useThemeMode() === 'light' ? colors.ink3 : '#747474';
    const step = useSetupStep();
    const band = useSetupBand();
    // The question that has had its dim, or long enough to show one.
    const [settled, setSettled] = useState<SetupStep | null>(null);
    useEffect(() => {
        if (band) {
            setSettled(step);
            return undefined;
        }
        const timer = setTimeout(() => setSettled(step), DIM_WAIT_MS);
        return () => clearTimeout(timer);
    }, [step, band]);
    // The Feed question never dims.
    const undimmed = !band && step !== null && (settled === step || step === 'feed');
    const [images, setImages] = useState<Partial<Record<Glyph, ImageSourcePropType>>>({});
    useEffect(() => {
        if (!setup || Platform.OS !== 'ios') return;
        for (const glyph of GLYPHS) {
            void MaterialIcons.getImageSource(glyph, 24, faint).then((source) => {
                if (source) setImages((loaded) => ({ ...loaded, [glyph]: source }));
            });
        }
    }, [setup, faint]);
    // Under the dim the symbols take ink, which dims to the drawing's grey where iconColor does apply.
    return { images: setup && undimmed ? images : {}, color: undimmed ? faint : colors.ink };
}

export default function AppLayout() {
    const { t } = useTranslation();
    const colors = useColors();
    // The one writer of the publication-star set every card reads.
    useStarredPublicationsSync();
    useOpeningTabBack();
    // Once per launch (the call is idempotent), before any browser opens; the native module may be absent.
    useEffect(() => {
        const state = require('@/lib/browser/browser-state') as typeof import('@/lib/browser/browser-state');
        // After the sweep, which spares the site of a fresh resume record, so a payment handoff's sign-in survives it.
        void state.sweepOnBoot().then(() => state.resumeOnBoot()).catch(() => {});
        // A Download all that did not finish carries on; a no-op when the flag is unset or ML Kit is absent.
        const models = require('@/lib/translation/language-models') as typeof import('@/lib/translation/language-models');
        models.resumeBulkOnLaunch();
        // The app language's models, so the feed translates without waiting on a download inside a timed call.
        models.getRequiredModelsOnLaunch((require('@/lib/stores/app-language-store') as typeof import('@/lib/stores/app-language-store')).useAppLanguageStore.getState().appLanguage);
    }, []);
    const chatShown = useFloatingChatShown();
    // In setup only its own tab answers: the others are off (code still moves between them), no badge.
    const setup = useSetupOn();
    const open = (useSegments() as string[])[2];
    const stopped = (tab: TabId) => ({ disabled: setup && tab !== open, disablePopToTop: setup || undefined });
    const faded = useFadedTabs(setup);
    const icon = (tab: TabId, symbol: 'newspaper' | 'list.bullet.indent' | 'globe' | 'bookmark' | 'gearshape', glyph: Glyph) => {
        const grey = tab !== open ? faded.images[glyph] : undefined;
        return grey ? (
            <Icon src={grey} renderingMode="original" />
        ) : (
            <Icon sf={{ default: symbol, selected: symbol }} src={<VectorIcon family={MaterialIcons} name={glyph} />} />
        );
    };
    const dot = {
        feed: useTabDot('feed'),
        stories: useTabDot('stories'),
        world: useTabDot('world'),
        library: useTabDot('library'),
        you: useTabDot('you'),
    };
    // The item label is the only thing VoiceOver and TalkBack read: a hidden
    // <Label> is not used for it and a blank badge adds nothing, so each
    // Trigger passes `accessibilityLabel` and a dot is spoken there.
    const label = (tab: TabId, on: boolean) =>
        on ? t('nav.tabNewA11y', { label: t(TAB_LABEL_KEYS[tab]) }) : t(TAB_LABEL_KEYS[tab]);

    // Stories' dot: something new in a followed story, or one never opened.
    // Every hook is called, then combined (a short-circuit skips a hook).
    const storiesNew = useStoriesDot();
    const storiesDot = dot.stories || storiesNew;
    // Library's dot: unread notices (its Inbox marks them read) OR a fact
    // check finished since Fact checks was seen (the reader's own request).
    // Combined here, so neither clears the other.
    const [unread, setUnread] = useState(false);
    useEffect(() => {
        const sub = observeUnreadCount().subscribe((n) => setUnread(n > 0));
        return () => sub.unsubscribe();
    }, []);
    const checksUnseen = useChecksUnseen();
    useEffect(() => setTabDot('library', checksUnseen), [checksUnseen]);
    const libraryDot = dot.library || unread;

    // Trigger order is the tab order. Which tab OPENS is the route the gate
    // replaces to (lib/navigation/startup-tab.ts), not this order.
    // Real Triggers with no wrapper: expo-router drops any other child type.
    const triggers: Record<TabId, ReactElement> = {
        feed: (
            <NativeTabs.Trigger key="feed" name="feed" {...stopped('feed')} disableScrollToTop accessibilityLabel={label('feed', dot.feed)}>
                <Label hidden>{t(TAB_LABEL_KEYS.feed)}</Label>
                <Badge hidden={setup || !dot.feed} />
                {icon('feed', 'newspaper', 'newspaper')}
            </NativeTabs.Trigger>
        ),
        stories: (
            <NativeTabs.Trigger key="stories" name="stories" {...stopped('stories')} disableScrollToTop accessibilityLabel={label('stories', storiesDot)}>
                <Label hidden>{t(TAB_LABEL_KEYS.stories)}</Label>
                <Badge hidden={setup || !storiesDot} />
                {icon('stories', 'list.bullet.indent', 'format-list-bulleted')}
            </NativeTabs.Trigger>
        ),
        world: (
            <NativeTabs.Trigger key="world" name="world" {...stopped('world')} disableScrollToTop accessibilityLabel={label('world', dot.world)}>
                <Label hidden>{t(TAB_LABEL_KEYS.world)}</Label>
                <Badge hidden={setup || !dot.world} />
                {icon('world', 'globe', 'public')}
            </NativeTabs.Trigger>
        ),
        library: (
            <NativeTabs.Trigger key="library" name="library" {...stopped('library')} disableScrollToTop accessibilityLabel={label('library', libraryDot)}>
                <Label hidden>{t(TAB_LABEL_KEYS.library)}</Label>
                <Badge hidden={setup || !libraryDot} />
                {icon('library', 'bookmark', 'bookmark-border')}
            </NativeTabs.Trigger>
        ),
        you: (
            <NativeTabs.Trigger key="you" name="you" {...stopped('you')} disableScrollToTop accessibilityLabel={label('you', dot.you)}>
                <Label hidden>{t(TAB_LABEL_KEYS.you)}</Label>
                <Badge hidden={setup || !dot.you} />
                {/* Settings (folder `you`): the gear. */}
                {icon('you', 'gearshape', 'settings')}
            </NativeTabs.Trigger>
        ),
    };
    return (
        <View style={{ flex: 1, backgroundColor: colors.base }}>
            <ErrorBoundary
                level="screen"
                FallbackComponent={FullScreenErrorFallback}
            >
                {/* Icons-only navbar: every `<Label hidden>` keeps the tab's
                    accessibility title (the string children) while suppressing the
                    visible caption. `hidden` on NativeTabsTriggerLabelProps is the
                    supported cross-platform mechanism (iOS + Android). */}
                <NativeTabs
                    // UIKit follows the phone's language, not the app's: the bar mirrors with our layout.
                    unstable_nativeProps={{ direction: I18nManager.isRTL ? 'rtl' : 'ltr' }}
                    // Android Back between tabs is useOpeningTabBack's.
                    backBehavior="none"
                    // Outline glyphs in ink3, the picked one in ink (the boards'
                    // tab bar). The selected PILL's tint is the system's on
                    // iOS 26 (no prop reaches it; native list).
                    tintColor={colors.ink}
                    iconColor={{ default: setup ? faded.color : colors.ink3, selected: colors.ink }}
                    badgeBackgroundColor={colors.accentMark}
                    minimizeBehavior={setup ? 'never' : 'onScrollDown'}
                    // iOS: under the open chat the bar still took presses meant
                    // for the composer's Send and Stop, which sit over it.
                    hidden={Platform.OS === 'ios' && chatShown}
                    disableHiddenAnimation
                >
                    {/* Five tabs: For you, Stories, Explore, Library,
                        Settings (folders feed, stories, world, library, you),
                        each with its own Stack. `disableScrollToTop` because the
                        tab's visible page handles a re-tap in JS (TabPages +
                        nav/page-scroll: scroll up, then refresh where the page
                        has one); popToRoot stays ON, so a re-tap
                        with a screen pushed in the tab's stack (One interest,
                        a View-all) pops back to the pages. SF Symbols and the
                        Material font only, so an icon change ships OTA. */}
                    {TAB_ORDER.map((tab) => triggers[tab])}
                </NativeTabs>
            </ErrorBoundary>
            {/* No bell: notices live in Library > Inbox, and the Library
                tab's dot says one is unread. */}
            <ModelDownloadBanner />
        </View>
    );
}
