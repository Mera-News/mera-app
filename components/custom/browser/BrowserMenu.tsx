import { PanelRow } from '@/components/custom/browser/BrowserPanel';
import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { Text } from '@/components/ui/text';
import type { CookieMode } from '@/lib/browser/site-keep';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import type { MenuLevel } from '@/components/custom/browser/useBrowserScreen';

export interface BrowserMenuProps {
  level: MenuLevel;
  onLevel: (l: MenuLevel) => void;
  closeThen: (f: () => void) => void;
  host: string;
  onReload: () => void;
  onOpenExternal: () => void;
  onShare: () => void;
  onDeleteSiteData: () => void;
  cookieOverride: CookieMode | null;
  onCookieMode: (m: CookieMode | null) => void;
  storageLine: string;
}

const MODES: (CookieMode | null)[] = [null, 'off', 'reject', 'accept'];

/** The ••• panel's rows. Sub-choices drill in here, never a second sheet. */
const BrowserMenu: React.FC<BrowserMenuProps> = (p) => {
  const { t } = useTranslation();
  const colors = useColors();
  const def = useBrowserSettingsStore((s) => s.cookieMode);
  const modeName = (m: CookieMode) => t(`browser.cookies.${m}`);

  if (p.level === 'cookies') {
    return (
      <View>
        <PanelRow testID="browser-menu-cookies-back" icon="chevron-left" label={t('browser.cookies.title')} accessibilityLabel={`${t('browser.back')}, ${t('browser.cookies.title')}`} onPress={() => p.onLevel('main')} />
        {MODES.map((m) => (
          <PanelRow
            key={m ?? 'default'}
            testID={`browser-cookie-${m ?? 'default'}`}
            radio
            selected={p.cookieOverride === m}
            label={m === null ? `${t('browser.cookies.useDefault')} (${modeName(def)})` : modeName(m)}
            onPress={() => p.onCookieMode(m)}
          />
        ))}
      </View>
    );
  }
  if (p.level === 'delete') {
    return (
      <View>
        <PanelRow testID="browser-menu-delete-back" icon="chevron-left" label={t('browser.menu.deleteSiteTitle')} accessibilityLabel={`${t('browser.back')}, ${t('browser.menu.deleteSiteTitle')}`} onPress={() => p.onLevel('main')} />
        <Text style={[SHEET.body, { color: colors.ink2, paddingHorizontal: SHEET.rowInset, paddingVertical: SHEET.section }]}>{t('browser.menu.deleteSiteBody', { site: p.host })}</Text>
        <View style={{ flexDirection: 'row', gap: SHEET.gap, paddingHorizontal: SHEET.rowInset, paddingBottom: SHEET.section }}>
          <Pressable
            testID="browser-menu-delete-cancel"
            accessibilityRole="button"
            accessibilityLabel={t('browser.settings.cancel')}
            onPress={() => p.onLevel('main')}
            style={{ flex: 1, minHeight: SHEET.controlHeight, borderRadius: SHEET.controlHeight / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.base }}
          >
            <Text style={[SHEET.label, { color: colors.ink }]}>{t('browser.settings.cancel')}</Text>
          </Pressable>
          <Pressable
            testID="browser-menu-delete-confirm"
            accessibilityRole="button"
            accessibilityLabel={t('browser.settings.delete')}
            onPress={() => p.closeThen(p.onDeleteSiteData)}
            style={{ flex: 1, minHeight: SHEET.controlHeight, borderRadius: SHEET.controlHeight / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.negative }}
          >
            <Text style={[SHEET.label, { color: colors.onAccent }]}>{t('browser.settings.delete')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <View>
      <PanelRow testID="browser-menu-reload" icon="refresh" label={t('browser.menu.reload')} onPress={() => p.closeThen(p.onReload)} />
      <PanelRow testID="browser-menu-open-external" icon="open-in-new" label={t('browser.menu.openInBrowser')} onPress={() => p.closeThen(p.onOpenExternal)} />
      <PanelRow testID="browser-menu-share" icon="ios-share" label={t('browser.menu.share')} onPress={() => p.closeThen(p.onShare)} />
      <PanelRow
        testID="browser-menu-cookies"
        icon="cookie"
        label={t('browser.menu.cookiesHere')}
        detail={modeName(p.cookieOverride ?? def)}
        chevron
        onPress={() => p.onLevel('cookies')}
      />
      <PanelRow testID="browser-menu-delete" icon="delete-outline" label={t('browser.menu.deleteSiteData')} destructive chevron onPress={() => p.onLevel('delete')} />
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: SHEET.gap }} />
      <Text testID="browser-menu-storage" style={[SHEET.caption, { color: colors.ink3, paddingHorizontal: SHEET.rowInset, paddingBottom: SHEET.section }]}>
        {p.storageLine}
      </Text>
    </View>
  );
};

export default BrowserMenu;
