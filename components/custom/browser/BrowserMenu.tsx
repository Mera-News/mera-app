import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Text } from '@/components/ui/text';
import type { CookieMode } from '@/lib/browser/site-keep';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

interface RowProps {
  testID: string;
  label: string;
  icon?: keyof typeof MaterialIcons.glyphMap;
  onPress: () => void;
  chevron?: boolean;
  checked?: boolean;
  destructive?: boolean;
}

const Row: React.FC<RowProps> = ({ testID, label, icon, onPress, chevron, checked, destructive }) => {
  const colors = useColors();
  const ink = destructive ? colors.negative : colors.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
      style={{
        minHeight: SHEET.controlHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: SHEET.rowIconGap,
        paddingHorizontal: SHEET.rowInset,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.line,
      }}
    >
      {icon ? <MaterialIcons name={icon} size={SHEET.iconSize} color={ink} /> : null}
      <Text style={[SHEET.label, { flex: 1, color: ink }]}>{label}</Text>
      {checked ? <MaterialIcons name="check" size={SHEET.iconSize} color={colors.ink} /> : null}
      {chevron ? <MaterialIcons name="chevron-right" size={SHEET.iconSize} color={colors.ink3} /> : null}
    </Pressable>
  );
};

export interface BrowserMenuProps {
  open: boolean;
  level: 'main' | 'cookies';
  onLevel: (l: 'main' | 'cookies') => void;
  onClose: () => void;
  onClosed: () => void;
  closeThen: (f: () => void) => void;
  translated: boolean;
  showingTranslation: boolean;
  onToggleTranslation: () => void;
  onReload: () => void;
  onOpenExternal: () => void;
  onShare: () => void;
  onDeleteSiteData: () => void;
  cookieOverride: CookieMode | null;
  onCookieMode: (m: CookieMode | null) => void;
  storageLine: string;
}

const MODES: (CookieMode | null)[] = [null, 'off', 'reject', 'accept'];

const BrowserMenu: React.FC<BrowserMenuProps> = (p) => {
  const { t } = useTranslation();
  const colors = useColors();
  const label = (m: CookieMode | null) => (m === null ? t('browser.cookies.useDefault') : t(`browser.cookies.${m}`));
  return (
    <BottomSheet open={p.open} onClose={p.onClose} onClosed={p.onClosed} testID="browser-menu">
      {p.level === 'cookies' ? (
        <View>
          <Row testID="browser-menu-cookies-back" icon="chevron-left" label={t('browser.back')} onPress={() => p.onLevel('main')} />
          {MODES.map((m) => (
            <Row key={m ?? 'default'} testID={`browser-cookie-${m ?? 'default'}`} label={label(m)} checked={p.cookieOverride === m} onPress={() => p.onCookieMode(m)} />
          ))}
        </View>
      ) : (
        <View>
          {p.translated ? (
            <Row
              testID="browser-menu-translation"
              icon="translate"
              label={t(p.showingTranslation ? 'browser.menu.showOriginal' : 'browser.menu.showTranslation')}
              onPress={() => p.closeThen(p.onToggleTranslation)}
            />
          ) : null}
          <Row testID="browser-menu-reload" icon="refresh" label={t('browser.menu.reload')} onPress={() => p.closeThen(p.onReload)} />
          <Row testID="browser-menu-open-external" icon="open-in-new" label={t('browser.menu.openInBrowser')} onPress={() => p.closeThen(p.onOpenExternal)} />
          <Row testID="browser-menu-share" icon="ios-share" label={t('browser.menu.share')} onPress={() => p.closeThen(p.onShare)} />
          <Row testID="browser-menu-cookies" icon="cookie" label={t('browser.menu.cookiesHere')} chevron onPress={() => p.onLevel('cookies')} />
          <Row testID="browser-menu-delete" icon="delete-outline" label={t('browser.menu.deleteSiteData')} destructive onPress={() => p.closeThen(p.onDeleteSiteData)} />
          <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: SHEET.gap }} />
          <Text testID="browser-menu-storage" style={[SHEET.caption, { color: colors.ink3, paddingHorizontal: SHEET.rowInset }]}>
            {p.storageLine}
          </Text>
        </View>
      )}
      <Pressable
        testID="browser-menu-cancel"
        accessibilityRole="button"
        accessibilityLabel={t('browser.settings.cancel')}
        onPress={p.onClose}
        style={{ minHeight: SHEET.controlHeight, marginTop: SHEET.gap, borderRadius: SHEET.controlHeight / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}
      >
        <Text style={[SHEET.label, { color: colors.ink }]}>{t('browser.settings.cancel')}</Text>
      </Pressable>
    </BottomSheet>
  );
};

export default BrowserMenu;
