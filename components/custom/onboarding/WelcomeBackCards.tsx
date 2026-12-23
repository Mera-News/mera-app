// The facts Welcome back shows, and only the ones the app has: an unknown fact leaves its card out.
// Without a plan no plan name is ever drawn (the backup card is the only one then).

import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { CustomerInfo } from 'react-native-purchases';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import type { ReturningPlan } from '@/components/custom/onboarding/returning-plan';
import { appearIn } from '@/components/ui/appear/presets';
import { APPEAR } from '@/components/ui/appear/tokens';
import { Text } from '@/components/ui/text';
import { useMotionAllowed } from '@/lib/motion-gate';
import { getActiveEntitlementInfo, getActiveTier, getCustomerInfoSafe } from '@/lib/revenuecat';
import { planRatio, useReadingPlans } from '@/lib/subscription/reading-plans';
import { tint, useColors } from '@/lib/theme/tokens';

const PLAN_NAME = {
  starter: 'subscription.planStarter',
  individual: 'subscription.planIndividual',
  professional: 'subscription.planProfessional',
} as const;

/** A bar that grows once to `share` percent; at rest at once without motion. */
function Bar({ share, color, motion, fromEnd }: { share: number; color: string; motion: boolean; fromEnd: boolean }) {
  const grown = useSharedValue(motion ? 0 : 1);
  useEffect(() => {
    grown.value = motion ? withTiming(1, { duration: 400 }) : 1;
  }, [motion, grown]);
  const width = useAnimatedStyle(() => ({ width: `${share * grown.value}%` }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, fromEnd && styles.barEnd, width]} />;
}

export default function WelcomeBackCards({ plan, backupAt }: { plan: ReturningPlan | null; backupAt: number | null }) {
  const { t, i18n } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const motion = useMotionAllowed();
  const sizes = useReadingPlans();
  const [info, setInfo] = useState<CustomerInfo | null>(null);

  useEffect(() => {
    if (!plan) return;
    let cancelled = false;
    void getCustomerInfoSafe().then((i) => {
      if (!cancelled) setInfo(i);
    });
    return () => {
      cancelled = true;
    };
  }, [plan]);

  const lower = plan === 'professional' ? 'individual' : 'starter';
  const ratio = plan && sizes ? planRatio(sizes[plan], sizes[lower]) : null;
  // The date only when the store's entitlement is this plan's: a plan known from our server has none.
  const entitlement = plan && getActiveTier(info) === plan ? getActiveEntitlementInfo(info) : null;

  const date = (ms: number) =>
    new Date(ms).toLocaleString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' });
  const renewsAt = entitlement?.expirationDate ? Date.parse(entitlement.expirationDate) : NaN;

  const card = (name: string, order: number, children: React.ReactNode, row = false) => (
    <Animated.View
      key={name}
      testID={`welcome-back-card-${name}`}
      entering={motion ? appearIn().delay(order * APPEAR.in) : undefined}
      style={[styles.card, row && styles.row, row && { flexDirection: dir.row }, { backgroundColor: colors.surface }]}
    >
      {children}
    </Animated.View>
  );
  const label = (text: string) => <Text style={[styles.label, { color: colors.ink2 }, dir.text]}>{text}</Text>;
  const fact = (name: string, order: number, icon: 'autorenew' | 'cloud-queue', title: string, value: string) =>
    card(
      name,
      order,
      <>
        <MaterialIcons name={icon} size={22} color={colors.ink2} />
        <View style={styles.fact}>
          {label(title)}
          <Text style={[styles.value, { color: colors.ink }, dir.text]}>{value}</Text>
        </View>
      </>,
      true,
    );

  return (
    <View style={styles.cards}>
      {plan && ratio
        ? card(
            'reading',
            0,
            <>
              {label(t('welcomeBack.reading'))}
              {([[lower, 100 / ratio, tint(colors.ink, 0.41)], [plan, 100, colors.accent]] as const).map(([tier, share, color]) => (
                <View key={tier} style={styles.plan}>
                  <Text style={[styles.planName, { color: colors.ink }, dir.text]}>{t(PLAN_NAME[tier])}</Text>
                  <Bar share={share} color={color} motion={motion} fromEnd={dir.flip} />
                </View>
              ))}
            </>,
          )
        : null}
      {entitlement && Number.isFinite(renewsAt)
        ? fact('renewal', 1, 'autorenew', t(entitlement.willRenew ? 'subscription.renewsOn' : 'subscription.expiresOn'), date(renewsAt))
        : null}
      {backupAt !== null ? fact('backup', 2, 'cloud-queue', t('backup.title'), date(backupAt)) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 12 },
  card: { borderRadius: 16, padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  fact: { flex: 1 },
  label: { fontSize: 14, lineHeight: 20 },
  value: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  plan: { gap: 6 },
  planName: { fontSize: 15, lineHeight: 21 },
  bar: { height: 14, borderRadius: 7 },
  barEnd: { alignSelf: 'flex-end' },
});
