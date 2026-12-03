import BrowserMenu from '@/components/custom/browser/BrowserMenu';
import { useBrowserScreen, type BrowserParams } from '@/components/custom/browser/useBrowserScreen';
import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import { BrowserView } from 'mera-news-browser';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const FRAME = 44;

const IconButton: React.FC<{ testID: string; label: string; icon: keyof typeof MaterialIcons.glyphMap; onPress: () => void; disabled?: boolean }> = ({
  testID, label, icon, onPress, disabled,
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
      <MaterialIcons name={icon} size={24} color={disabled ? colors.ink3 : colors.ink} />
    </Pressable>
  );
};

/** Top bar, one status line while there is something to say, then the page. */
const BrowserScreen: React.FC<BrowserParams> = (params) => {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const b = useBrowserScreen(params);

  return (
    <View style={{ flex: 1, backgroundColor: colors.base, paddingTop: insets.top }} testID="browser-screen">
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
        <IconButton testID="browser-close" label={t('browser.close')} icon="close" onPress={b.close} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }} accessible accessibilityLabel={b.secure ? `${b.host}, ${t('browser.secure')}` : b.host}>
          {b.secure ? <MaterialIcons name="lock" size={14} color={colors.ink3} /> : null}
          <Text testID="browser-host" numberOfLines={1} style={{ flexShrink: 1, color: colors.ink2, fontSize: 15, lineHeight: 22 }}>
            {b.host}
          </Text>
        </View>
        <IconButton testID="browser-back" label={t('browser.back')} icon="chevron-left" onPress={() => b.view.current?.goBack()} disabled={!b.nav.canGoBack} />
        <IconButton testID="browser-forward" label={t('browser.forward')} icon="chevron-right" onPress={() => b.view.current?.goForward()} disabled={!b.nav.canGoForward} />
        <IconButton testID="browser-more" label={t('browser.more')} icon="more-horiz" onPress={b.openMenu} />
      </View>
      <Appear show={b.statusVisible} rise={0}>
        {b.status ? (
          <View testID="browser-status" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 36 }}>
            <Text style={{ flex: 1, color: colors.ink2, fontSize: 14, lineHeight: 20 }}>{b.status.text}</Text>
            {b.status.action ? (
              <Pressable
                testID="browser-status-action"
                accessibilityRole="button"
                onPress={() => b.onStatusAction()}
                style={{ minHeight: FRAME, justifyContent: 'center' }}
              >
                <Text style={{ color: colors.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>
                  {b.status.label}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Appear>
      <View style={{ flex: 1 }}>
        {b.setup ? (
          <BrowserView
            key={b.viewKey}
            ref={b.view}
            initialUrl={b.startUrl}
            container={b.setup.container}
            consent={b.setup.consent}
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
      </View>
      <BrowserMenu
        open={b.menuOpen}
        level={b.menuLevel}
        onLevel={b.setMenuLevel}
        onClose={b.closeMenu}
        onClosed={b.runAfterMenu}
        closeThen={b.closeThen}
        translated={b.translated}
        showingTranslation={b.showingTranslation}
        onToggleTranslation={b.toggleTranslation}
        onReload={b.reload}
        onOpenExternal={b.openExternal}
        onShare={b.share}
        onDeleteSiteData={b.deleteSiteData}
        cookieOverride={b.cookieOverride}
        onCookieMode={b.setSiteCookieMode}
        storageLine={b.storageLine}
      />
    </View>
  );
};

export default BrowserScreen;
