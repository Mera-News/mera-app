import BrowserLanguagePanel from '@/components/custom/browser/BrowserLanguagePanel';
import BrowserMenu from '@/components/custom/browser/BrowserMenu';
import BrowserAskPanel from '@/components/custom/browser/BrowserAskPanel';
import BrowserInfoCard from '@/components/custom/browser/BrowserInfoCard';
import { BAR_RADIUS, BrowserPanel, BrowserStrip, useBarEdge } from '@/components/custom/browser/BrowserPanel';
import LanguageChip from '@/components/custom/browser/LanguageChip';
import PageScan from '@/components/custom/browser/PageScan';
import TranslatingSweep from '@/components/custom/browser/TranslatingSweep';
import { useBrowserScreen, type BrowserParams } from '@/components/custom/browser/useBrowserScreen';
import ImprovingTranslationIcon from '@/components/custom/ImprovingTranslationIcon';
import ToastDeck from '@/components/custom/toast/ToastDeck';
import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import { systemReduceMotion } from '@/lib/motion-gate';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import { BrowserView } from 'mera-news-browser';
import { useNavigation } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const FRAME = 44;
/** A swipe from the leading edge this far goes back, as on the app's other screens. */
const EDGE_WIDTH = 24;
const SWIPE_BACK_PX = 60;

const IconButton: React.FC<{ testID: string; label: string; icon: keyof typeof MaterialIcons.glyphMap; onPress: () => void; disabled?: boolean; children?: React.ReactNode }> = ({
  testID, label, icon, onPress, disabled, children,
}) => {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ width: FRAME, height: FRAME, alignItems: 'center', justifyContent: 'center' }}
    >
      {children ?? <MaterialIcons name={icon} size={24} color={disabled ? colors.ink3 : colors.ink} />}
    </Pressable>
  );
};

/** Top bar (which says when the page is translating), the page, and one status line over its top while there is something else to say. */
const BrowserScreen: React.FC<BrowserParams> = (params) => {
  const { t } = useTranslation();
  const colors = useColors();
  const barEdge = useBarEdge();
  const insets = useSafeAreaInsets();
  const b = useBrowserScreen(params);
  const gpc = useBrowserSettingsStore((s) => s.gpc);
  const { permissions, motionSensors, dialogLimit, httpsUpgrade } = useBrowserSettingsStore((s) => s.protections);
  // Read when the view is built: a stable object, so a switch changed later waits for the next open.
  const protections = useMemo(() => ({ permissions, motionSensors, dialogLimit, httpsUpgrade }), [permissions, motionSensors, dialogLimit, httpsUpgrade]);
  const rtl = I18nManager.isRTL;
  // Starts only from the leading edge and only once it has moved sideways, so taps on the page are untouched.
  const edgeSwipe = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .withTestId('browser-edge-swipe')
        .hitSlop(rtl ? { right: 0, width: EDGE_WIDTH } : { left: 0, width: EDGE_WIDTH })
        .activeOffsetX(rtl ? -20 : 20)
        .failOffsetY([-20, 20])
        .onEnd((e) => {
          if (e.translationX * (rtl ? -1 : 1) > SWIPE_BACK_PX) b.back();
        }),
    [rtl, b.back],
  );
  // The bar grows with Dynamic Type; panels hang from its measured bottom.
  const [barBottom, setBarBottom] = useState(insets.top + FRAME);
  // Mount the deck once the open transition ends: an overlay mounted mid-transition on iOS can land under the screen for good.
  // The stack's transitionEnd is not in the core event map.
  const navigation = useNavigation() as unknown as { addListener: (event: 'transitionEnd', cb: (e: { data: { closing: boolean } }) => void) => () => void };
  const [presented, setPresented] = useState(false);
  useEffect(() => navigation.addListener('transitionEnd', (e) => { if (!e.data.closing) setPresented(true); }), [navigation]);

  // The swipe up that puts the status line away, for screen readers.
  const dismissable = { accessibilityActions: [{ name: 'dismiss', label: t('conflict.dismiss') }], onAccessibilityAction: b.closeStatus };

  return (
    // Its own gesture root, so the edge swipe never depends on how the route is presented.
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.base }} testID="browser-screen">
      {/* The bar (owner): opaque with the status area, rounded at the bottom with a hairline edge, and
          drawn above the drawers so they slide out from behind it. */}
      <View
        testID="browser-bar"
        onLayout={(e) => setBarBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
        style={{
          paddingTop: insets.top,
          backgroundColor: colors.surface,
          borderBottomLeftRadius: BAR_RADIUS,
          borderBottomRightRadius: BAR_RADIUS,
          ...barEdge,
          overflow: 'hidden',
          zIndex: 2,
          elevation: 2,
        }}
      >
        {/* The bar says when a page is being worked on (owner), with words in place of the host: a sweep behind
            the icons while it translates, the whole bar flowing and the info button's translate glyph redrawn while the cloud
            sharpens it. The key starts each from its own beginning. */}
        {b.working ? <TranslatingSweep key={b.working} sharpening={b.working === 'refining'} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
        <IconButton testID="browser-back" label={t('browser.back')} icon="chevron-left" onPress={b.back} />
        <View
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          accessible
          accessibilityLabel={b.working ? t(b.working === 'translating' ? 'browser.bar.translating' : 'browser.bar.sharpening') : b.secure ? `${b.host}, ${t('browser.secure')}` : b.host}
        >
          {b.working ? (
            // Two lines at 13/18 fit the 44pt row, so long translations (de, kn) wrap before they cut.
            <Text testID="browser-translating" numberOfLines={2} style={{ flexShrink: 1, color: colors.ink, fontSize: 13, lineHeight: 18 }}>
              {t(b.working === 'translating' ? 'browser.bar.translating' : 'browser.bar.sharpening')}
            </Text>
          ) : (
            <>
              {b.secure ? <MaterialIcons name="lock" size={14} color={colors.ink3} /> : null}
              <Text testID="browser-host" numberOfLines={1} style={{ flexShrink: 1, color: colors.ink2, fontSize: 15, lineHeight: 22 }}>
                {b.host}
              </Text>
            </>
          )}
        </View>
        {b.chip?.mode === 'translated' ? (
          <IconButton testID="browser-info" label={t('browser.info.a11y')} icon="translate" onPress={b.toggleInfo}>
            {b.working === 'refining' ? <ImprovingTranslationIcon working size={24} color={colors.ink} /> : undefined}
          </IconButton>
        ) : null}
        {b.chip ? <LanguageChip mode={b.chip.mode} name={b.chip.name} pageName={b.chip.pageName} engine={b.chip.engine} expanded={b.panel === 'lang'} onPress={b.toggleLang} /> : null}
        <IconButton testID="browser-more" label={t('browser.more')} icon="more-horiz" onPress={b.toggleMenu} />
        </View>
      </View>
      <BrowserStrip show={b.statusVisible && !!b.status} top={barBottom} covered={!!b.panel} onClose={b.closeStatus} testID="browser-status">
        <View testID="browser-status" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 4, minHeight: FRAME }}>
          <Text {...dismissable} style={{ flex: 1, color: colors.ink2, fontSize: 14, lineHeight: 20 }}>{b.status?.text}</Text>
          {b.status?.action ? (
            // Long labels (de, kn, largest text) wrap here, so the message keeps more than half the line.
            <Pressable
              {...dismissable}
              testID="browser-status-action"
              accessibilityRole="button"
              onPress={() => b.onStatusAction()}
              style={{ minHeight: FRAME, maxWidth: '45%', justifyContent: 'center' }}
            >
              <Text style={{ color: colors.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>
                {b.status.label}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </BrowserStrip>
      <GestureDetector gesture={edgeSwipe}>
        <View testID="browser-page" style={{ flex: 1 }} importantForAccessibility={b.panel ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={!!b.panel}>
          {b.setup ? (
            <BrowserView
              key={b.viewKey}
              ref={b.view}
              initialUrl={b.startUrl}
              container={b.setup.container}
              consent={b.setup.consent}
              globalPrivacyControl={gpc}
              protections={protections}
              translation={b.translation}
              handoffHosts={['accounts.google.com']}
              onNavigation={b.onNavigation}
              onExternalUrl={b.onExternalUrl}
              onPopupBlocked={b.onPopupBlocked}
              onLoadError={b.onLoadError}
              onConsent={b.onConsent}
              onTranslationState={b.onTranslationState}
            />
          ) : null}
          {/* Over the still black view until the page is drawn: the app's own background and a thin load line. */}
          <Appear show={b.cover !== null} animateOnMount={false} style={StyleSheet.absoluteFill} pointerEvents="none">
            <View testID="browser-load-cover" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flex: 1, backgroundColor: colors.base }}>
              <View style={{ height: 2, backgroundColor: colors.line }}>
                <View testID="browser-load-line" style={{ height: 2, width: `${Math.round((b.cover ?? 1) * 100)}%`, backgroundColor: colors.accentMark }} />
              </View>
            </View>
          </Appear>
          {/* Over the page, never in it: no touches, no layout. Lite phones sweep too (owner); Reduce Motion does not. */}
          {b.scan && !systemReduceMotion() ? <PageScan key={b.scan.id} direction={b.scan.direction} onDone={b.endScan} /> : null}
        </View>
      </GestureDetector>
      <BrowserPanel open={b.panel === 'menu'} top={barBottom} onClose={b.closePanel} closeLabel={t('conflict.dismiss')} testID="browser-menu">
        <BrowserMenu
          level={b.menuLevel}
          onLevel={b.setMenuLevel}
          closeThen={b.closeThen}
          host={b.host}
          onReload={b.reload}
          onOpenExternal={b.openExternal}
          onShare={b.share}
          onDeleteSiteData={b.deleteSiteData}
          cookieOverride={b.cookieOverride}
          onCookieMode={b.setSiteCookieMode}
          storageLine={b.storageLine}
        />
      </BrowserPanel>
      <BrowserPanel open={b.panel === 'ask'} top={barBottom} onClose={() => b.answerAsk(false)} closeLabel={t('conflict.dismiss')} testID="browser-ask-panel">
        {b.ask ? <BrowserAskPanel target={b.ask} onAnswer={b.answerAsk} /> : null}
      </BrowserPanel>
      {b.chip ? (
        <BrowserPanel open={b.panel === 'lang'} top={barBottom} onClose={b.closePanel} closeLabel={t('conflict.dismiss')} testID="browser-lang-panel">
          <BrowserLanguagePanel pageName={b.chip.pageName} current={b.chip.current} options={b.options} onPick={b.onPick} />
        </BrowserPanel>
      ) : null}
      {b.chip ? (
        <BrowserPanel open={b.panel === 'info'} top={barBottom} onClose={b.closePanel} closeLabel={t('conflict.dismiss')} testID="browser-info-panel">
          <BrowserInfoCard source={b.infoSource} engine={b.engine} onClose={b.closePanel} />
        </BrowserPanel>
      ) : null}
      {/* The root deck steps aside over the browser; this one attaches with the modal, so it paints above it. */}
      {presented ? <ToastDeck host="browser" /> : null}
    </GestureHandlerRootView>
  );
};

export default BrowserScreen;
