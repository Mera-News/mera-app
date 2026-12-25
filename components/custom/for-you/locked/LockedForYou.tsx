// The For You tab on Free (Mera AI off): the canvas loop, its narration, and two buttons. Shown instead
// of the pager, so there is no For You header, no Feed bar and no scoring progress here. Nothing else is
// said here (owner: minimum text). The picture is centred in the room left; the buttons sit at the bottom.
//
// - Trial on offer: "Try Mera AI free for 30 days" starts it (A1's startTrial) and on `started` the
//   reader lands on Profile with the Add a fact sheet open (openForYouProfileWithAddFact). The pager
//   mounts as the access flips and takes the one-shot Profile request.
// - No trial on offer: "Enable Mera AI" opens the RevenueCat paywall. Why there is none is never said.
// - Offer not known yet: the button's place is held empty, so an offer never appears and goes away.
// - "No, I'll use the free version", always there under the main button, opens Explore on their newest tab.
// - Offline and failed say so, above the buttons so these stay put, and keep Try; there is no retry daemon.
//
// One shared clock drives the picture and the captions. It runs only while this screen is focused and
// the app is in front, and only when motion is allowed; Lite and Reduce Motion hold STILL_MS.
// A screen reader gets the whole narration once, as one label; the animated captions are hidden.
import { router, type Href } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { cancelAnimation, Easing, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

import MeraLogo from '@/components/custom/MeraLogo';
import { consumePendingPage, navigateToPage, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import type { PageId } from '@/components/custom/nav/page-registry';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { checkRequirements } from '@/lib/mera-protocol-toolkit/core/systemRequirements';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { usePageOrderStore } from '@/lib/navigation/page-order';
import { TAB_BAR_HEIGHT, useTabBarClearance } from '@/lib/navigation/tab-bar';
import { openForYouProfileWithAddFact, PAYWALL_ROUTE } from '@/lib/subscription/mera-ai-navigation';
import { startTrial, useServerTrialOffer } from '@/lib/subscription/trial';
import { useColors } from '@/lib/theme/tokens';

import { Fx } from './Fx';
import { LockedStage } from './LockedStage';
import { CAPTIONS, LOOP_MS, STILL_MS } from './locked-timeline';

type Notice = 'offline' | 'failed' | 'used';

const CAPTION_LINE = 30;
const MAX_SCALE = 1.6;

function useLoopClock() {
  const clock = useSharedValue(STILL_MS);
  const onScreen = useAnimationsActive();
  const motion = useMotionAllowed();
  const running = loopRuns(onScreen, motion);
  useEffect(() => {
    if (!motion) {
      cancelAnimation(clock);
      clock.set(STILL_MS);
      return undefined;
    }
    if (!running) {
      cancelAnimation(clock);
      return undefined;
    }
    clock.set(0);
    clock.set(withRepeat(withTiming(LOOP_MS, { duration: LOOP_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(clock);
  }, [clock, motion, running]);
  return clock;
}

export default function LockedForYou() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // The bar joins the tab's safe area only after the first layout, and on the first landing nothing has
  // measured it yet: start from its known height, or the buttons jump up when it arrives. iOS 26's floating
  // bar takes 83 on every iPhone, also on an SE, which has no home indicator.
  const homeIndicator = initialWindowMetrics?.insets.bottom ?? 0;
  const barFloor = Platform.OS !== 'ios' ? 0 : parseInt(String(Platform.Version), 10) >= 26 ? 83 : homeIndicator + TAB_BAR_HEIGHT;
  const clearance = Math.max(useTabBarClearance(), barFloor);
  const motion = useMotionAllowed();
  const clock = useLoopClock();
  const offer = useServerTrialOffer();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const unknown = offer === undefined;
  const noticeText = notice ? t(notice === 'used' ? 'errors.somethingWentWrong' : `trial.${notice}`) : null;
  // accessibilityLiveRegion is Android only.
  useEffect(() => {
    if (noticeText && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(noticeText);
  }, [noticeText]);

  const onTry = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    // Asked for first: the pager mounts while the start is still finishing, and opens on Profile.
    setPendingPage('profile');
    const result = await startTrial();
    setBusy(false);
    if (result === 'started') return openForYouProfileWithAddFact();
    consumePendingPage('feed');
    setNotice(result);
  };

  const narration = CAPTIONS.map((c) => t(c.key)).join('. ');
  const lineHeight = CAPTION_LINE * Math.min(fontScale, MAX_SCALE);

  return (
    <View testID="feed-locked" style={{ flex: 1, paddingTop: insets.top + 8 }}>
      <ScrollView
        testID="feed-locked-scroll"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: clearance + 8 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexGrow: 1, justifyContent: 'center' }}>
          {motion ? (
            <>
              <LockedStage clock={clock} width={width} />
              <View
                testID="feed-locked-narration"
                accessible
                accessibilityRole="header"
                accessibilityLabel={narration}
                style={{ paddingHorizontal: 28, paddingTop: 14, height: lineHeight * 2 + 14 }}
              >
                <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flex: 1 }}>
                  {CAPTIONS.map((c) => (
                    <Fx key={c.key} clock={clock} track={c.track} style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
                      <Text
                        maxFontSizeMultiplier={MAX_SCALE}
                        style={{ textAlign: 'center', fontSize: 22, lineHeight: CAPTION_LINE, fontWeight: '700', color: colors.ink }}
                      >
                        {t(c.key)}
                      </Text>
                    </Fx>
                  ))}
                </View>
              </View>
            </>
          ) : (
            <StillBlock />
          )}
        </View>

        <View style={{ paddingHorizontal: 28, paddingTop: 16, gap: 12 }}>
          {noticeText ? (
            <Text
              testID="feed-locked-notice"
              accessibilityLiveRegion="polite"
              style={{ textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.ink }}
            >
              {noticeText}
            </Text>
          ) : null}
          {/* The offer is spent before the plan arrives: while busy it stays Try. */}
          {unknown || busy || offer?.eligible ? (
            <View
              pointerEvents={unknown ? 'none' : 'auto'}
              accessibilityElementsHidden={unknown}
              importantForAccessibility={unknown ? 'no-hide-descendants' : 'auto'}
              style={{ opacity: unknown ? 0 : 1 }}
            >
              <Button testID="feed-locked-try" label={t('meraAiLock.tryFree')} busy={busy} onPress={onTry} />
            </View>
          ) : (
            <Button testID="feed-locked-enable" label={t('meraAiLock.enable')} onPress={() => router.push(PAYWALL_ROUTE)} />
          )}
          {/* Off while the trial starts: its success would pull the reader back from Explore to Profile. */}
          <Button testID="feed-locked-use-free" label={t('meraAiLock.useFree')} secondary busy={busy} onPress={() => navigateToPage((usePageOrderStore.getState().stored?.[0] as PageId | undefined) ?? 'world')} />
        </View>
        {/* The link's place is kept, so the buttons do not move when the phone check answers. */}
        <View style={{ minHeight: 44, marginTop: 8 }}>
          <OnPhoneLink />
        </View>
      </ScrollView>
    </View>
  );
}

/** Opens a screen of the For You tab's own stack: Back returns here. */
function OnPhoneLink() {
  const { t } = useTranslation();
  const colors = useColors();
  const [canRun, setCanRun] = useState(false);
  useEffect(() => {
    let alive = true;
    checkRequirements().then(
      (r) => alive && setCanRun(r.supported),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  if (!canRun) return null;
  return (
    <Pressable
      testID="feed-locked-on-phone"
      accessibilityRole="link"
      onPress={() => router.push('/logged-in/app_container/feed/mera-protocol' as Href)}
      style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 28 }}
    >
      <Text style={{ textAlign: 'center', fontSize: 14, lineHeight: 21, color: colors.accentText, textDecorationLine: 'underline' }}>
        {t('download.betaTitle', { title: t('meraProtocol.stepOnTitle') })}
      </Text>
    </Pressable>
  );
}

/** With motion off: no frozen frame (it would read as "all caught up"), the logo and two plain lines. */
function StillBlock() {
  const { t } = useTranslation();
  const colors = useColors();
  const line = { textAlign: 'center', fontSize: 20, lineHeight: 28, fontWeight: '700', color: colors.ink } as const;
  return (
    <View testID="feed-locked-still" style={{ paddingHorizontal: 28, paddingTop: 16, gap: 8, alignItems: 'center' }}>
      <MeraLogo size={56} />
      <Text style={line}>{t('meraAiLock.stillReads')}</Text>
      <Text style={line}>{t('meraAiLock.stillTalk')}</Text>
    </View>
  );
}

function Button({ testID, label, busy = false, secondary = false, onPress }: { testID: string; label: string; busy?: boolean; secondary?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled: busy }} testID={testID}>
      {/* Static style on an inner View: a function style on a Pressable is dropped on device. */}
      <View
        style={{
          // Grows with large text and long languages; one line stays 52 tall.
          minHeight: 52,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderRadius: 26,
          borderWidth: 1,
          borderColor: secondary ? colors.ink : colors.accent,
          backgroundColor: secondary ? undefined : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.7 : 1,
        }}
      >
        <Text style={{ textAlign: 'center', color: secondary ? colors.ink : colors.onAccent, fontSize: 17, lineHeight: 24, fontWeight: '600' }}>{label}</Text>
      </View>
    </Pressable>
  );
}
