import { Stack } from 'expo-router';
import { View } from 'react-native';
import { useColors } from '@/lib/theme/tokens';
import { useRestoreInProgress } from '@/lib/navigation/use-restore-state';
import { isSplashHeld } from '@/lib/splash-hold';

import FeedbackWidgetModal from '@/components/custom/FeedbackWidgetModal';
import FeedbackRequestAutoShowHost from '@/components/custom/feedback-request/FeedbackRequestAutoShowHost';
import ReauthOnReturn from '@/components/custom/auth/ReauthOnReturn';
import FloatingChatHost from '@/components/custom/floating-chat/FloatingChatHost';
import MeraButtonHost from '@/components/custom/mera-button/MeraButtonHost';
import ConsentGate from '@/components/custom/auth/ConsentGate';
import NotificationSheetHost from '@/components/custom/notifications/NotificationSheetHost';
import WhatsNewHost from '@/components/custom/notifications/WhatsNewHost';
import IdentitySwitchWatcher from '@/components/custom/auth/IdentitySwitchWatcher';
import AutoPaywallHost from '@/components/custom/for-you/AutoPaywallHost';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import SetupHost from '@/components/custom/setup/SetupHost';
import { useSetupStep } from '@/lib/setup/setup-store';

export default function LoggedInLayout() {
  const colors = useColors();
  // Pushes use the platform's own transition (owner: library animations). A restore rebuilds the
  // stack with no animation at all.
  const restoring = useRestoreInProgress();
  const push = restoring ? 'none' : 'default';
  const fade = restoring ? 'none' : 'fade';
  // Setup's two full pages lie over the app: a screen reader reads the page only.
  const step = useSetupStep();
  const covered = step === 'trial' || step === 'ending';

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.base },
            animation: push,
            // iOS's native fade is 500 ms untimed (owner: snappy). iOS only; the push ignores it.
            animationDuration: 150,
          }}
        >
          <Stack.Screen
            name="index"
            // The gate and onboarding open on the logo the screen before them shows: a push slides it over itself.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="onboarding"
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="welcome-back"
            options={() => ({
              headerShown: false,
              animation: isSplashHeld() ? 'none' : push
            })}
          />
          <Stack.Screen
            name="app_container"
            // Into the app is a short fade, from the native splash or from the launch logo.
            options={() => ({
              headerShown: false,
              animation: isSplashHeld() ? 'none' : fade
            })}
          />
          <Stack.Screen
            name="suggestion-detail"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="sources-publishers"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="sources-articles"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="persona-articles"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="country-articles"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="publisher-articles"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="publication"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="notifications"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="article-detail"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="config-panel"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="sources"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="profile-advanced"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="saved-suggestions"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="story-timeline"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          <Stack.Screen
            name="fact-feed"
            // A redirect stub now (One interest lives in the Feed tab's stack):
            // no slide-in for a screen that is never drawn.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="facts"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="publication-preferences"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="visited-publications"
            // Redirect stub (navx): nothing to slide in.
            options={{ headerShown: false, animation: 'none' }}
          />
          <Stack.Screen
            name="browser"
            // Slides in from the right like the edge swipe that closes it (owner). The native swipe is off:
            // the browser's own edge swipe goes back a page before it leaves.
            options={{ headerShown: false, animation: restoring ? 'none' : 'slide_from_right', gestureEnabled: false }}
          />
          <Stack.Screen
            name="publication-history"
            options={{
              headerShown: false,
              animation: push
            }}
          />
          {/* The app's first modal presentation. A route, not an in-tree Modal,
              because a push tap can only open a route (NotificationHref and the
              stash/PIN/startup-gate machinery are route-based), so one route
              serves the push, the drawer row and the auto-show host. The
              transparent content style overrides the black page fill above, or
              the card would sit on a black page instead of over the app. */}
          <Stack.Screen
            name="feedback-request"
            options={{
              headerShown: false,
              presentation: 'transparentModal',
              animation: fade,
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
        </Stack>
      </View>
      {/* A session that died mid-use goes to the sign-in gate on the next
          return to the app, never mid-read (renders nothing). */}
      <ReauthOnReturn />
      {/* The one Mera button, before the chat so the panel draws over it.
          It decides from the route where it shows (MeraButtonHost). */}
      <MeraButtonHost />
      <FloatingChatHost />
      {/* Setup's question card over the real screens: above the tab bar, under the sheets and toasts. */}
      <SetupHost />
      <FeedbackWidgetModal />
      {/* Renders nothing. Pops a live feedback request up once per request
          when nothing else is on screen; see its header for what it waits on. */}
      <FeedbackRequestAutoShowHost />
      {/* Renders nothing until asked: What's new (an App updated row, or
          WhatsNewHost) and A fact ended. */}
      <NotificationSheetHost />
      {/* Renders nothing. Opens What's new by itself, once per feature release. */}
      <WhatsNewHost />
      <AppSheetHost />
      {/* Renders nothing. Opens Manage plan's paywall once per reset day when the
          daily reading runs out. */}
      <AutoPaywallHost />
      {/* Renders nothing — a mounted effect, and the catch-all for an account
          switch that got past the gates. It has to live HERE rather than on a
          screen: the gates unmount as soon as they route, and the case this
          exists for is the session atom resolving AFTER that. Ignores an
          unresolved session unconditionally (that is the offline path) and
          fires at most once per process. */}
      <IdentitySwitchWatcher />
      {/* MUST be last: renders an in-place full-screen overlay (not a
          navigation, unlike the two gates above) when the session user's
          accepted terms/privacy versions are missing or stale, and needs to
          paint over everything else mounted in this tree — including
          FloatingChatHost and the feedback modal above. Outranks onboarding
          and the paywall; see its own header for why it carries no
          app_container path filter. */}
      <ConsentGate />
    </View>
  );
}
