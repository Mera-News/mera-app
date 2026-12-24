// What the app hands the "Switch and compare" paywall (RevenueCat custom variables, all strings): its texts in the
// app's language, the plan held now, the yearly saving and the layout. A paywall that names none of them ignores them.
import i18next from 'i18next';
import { Dimensions, PixelRatio, Platform } from 'react-native';
import type { CustomerInfo, PurchasesOffering, PurchasesPackage } from 'react-native-purchases';
import type { CustomVariables } from 'react-native-purchases-ui';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { getActiveEntitlementInfo, getActiveTier } from '@/lib/revenuecat';
import { freeHasLiveChat } from '@/lib/subscription/live-chat';

/** Plan and period, by the package that sells them. */
const PACKAGES = {
    im: 'monthly-individual',
    iy: 'yearly-individual',
    pm: 'monthly-professional',
    py: 'yearly-professional',
} as const;
type Choice = keyof typeof PACKAGES;
const CHOICES = Object.keys(PACKAGES) as Choice[];

// Measured at 375 points: a word for Free too wide for its column, plan names too wide for theirs, and
// labels that take three lines beside two plan columns.
const WIDE_FREE = new Set(['be', 'bg', 'de', 'lt', 'lv', 'mk', 'ru', 'sl', 'uk']);
const WIDE_PLANS = new Set(['be', 'bg', 'el', 'et', 'is', 'ja', 'ka', 'mk', 'ru', 'uk']);
const TALL_LABELS = new Set(['ga', 'pl', 'sw', 'ta']);
const WIDE_SCRIPTS = new Set(['bn', 'kn', 'ta', 'te']);

/** The reader's own plan as sold here, or null (Free, a trial, a plan these packages do not sell). */
function heldChoice(info: CustomerInfo | null, packages: Partial<Record<Choice, PurchasesPackage>>): Choice | null {
    const held = getActiveEntitlementInfo(info);
    if (!held) return null;
    const id = held.productIdentifier;
    // Google Play reports the subscription and its base plan apart; the package joins them.
    const ids = [id, `${id}:${held.productPlanIdentifier}`];
    return CHOICES.find((c) => ids.includes(packages[c]?.product.identifier ?? '')) ?? null;
}

/** What a year costs less than twelve months, in whole percent; 0 when it cannot be told. */
function savingPercent(month?: PurchasesPackage, year?: PurchasesPackage): number {
    if (!month || !year || !(month.product.price > 0) || month.product.currencyCode !== year.product.currencyCode) return 0;
    // Rounded down, so the paywall never promises more than the store gives; the tiny part undoes float error.
    return Math.floor((1 - year.product.price / (12 * month.product.price)) * 100 + 1e-9);
}

/** `phoneAi`: Mera AI can run on this phone now, which Free includes, with unlimited reading. */
export function paywallValues(offering: PurchasesOffering, info: CustomerInfo | null, phoneAi: boolean): CustomVariables {
    const { t } = i18next;
    const lang = i18next.language;
    const packages: Partial<Record<Choice, PurchasesPackage>> = Object.fromEntries(
        CHOICES.map((c) => [c, offering.availablePackages.find((p) => p.identifier === PACKAGES[c])]),
    );
    const tier = getActiveTier(info);
    const pays = tier === 'individual' || tier === 'professional';
    const mine = pays ? heldChoice(info, packages) : null;

    const names = { i: t('paywall.individual'), p: t('paywall.professional') };
    const values: Record<string, string> = {
        title_i: t('subscription.planIndividual'),
        title_p: t('subscription.planProfessional'),
        ind: names.i,
        pro: names.p,
        free: t('subscription.freePlan'),
        who_i: t('paywall.whoIndividual'),
        who_p: t('paywall.whoProfessional'),
        monthly: t('paywall.monthly'),
        yearly: t('paywall.yearly'),
        current: t('paywall.currentPlan'),
        restore: t('you.settings.restorePurchases'),
        terms: t('paywall.terms'),
        privacy: t('paywall.privacy'),
        more: t('paywall.rows.more'),
        follow: t('paywall.rows.follow'),
        facts: t('factCheck.title'),
        picked: t('paywall.rows.picked'),
        talk: t('paywall.rows.talk'),
        live: t('paywall.rows.live'),
        cloud: t('paywall.rows.cloud'),
        headlines: t('paywall.rows.headlines'),
        search: t('world.search.placeholder'),
        translate: t('browser.settings.translateTitle'),
        saved: t('savedExport.docTitle'),
        reminders: t('paywall.rows.reminders'),
        lock: t('you.settings.appLock'),
        backup: t('backup.title'),
    };
    const stop = /^(ja|zh)/.test(lang) ? '。' : '. ';
    for (const c of CHOICES) {
        const price = packages[c]?.product.priceString ?? '';
        const per = price && t(c[1] === 'm' ? 'paywall.pricePerMonth' : 'paywall.pricePerYear', { price });
        values[`price_${c}`] = per;
        values[`sw_${c}`] = t('paywall.switchFor', { price: per });
        values[`legal_${c}`] = (per && per.replace(/\.$/, '') + stop) + t('paywall.fine');
    }
    for (const plan of ['i', 'p'] as const) {
        const percent = savingPercent(packages[`${plan}m`], packages[`${plan}y`]);
        values[`sub_${plan}`] = t('paywall.subscribeTo', { plan: names[plan] });
        values[`save_${plan}`] = percent >= 1 ? t('paywall.save', { percent }) : '';
    }

    // Layout. The paywall opens as a sheet on the iPhone, 10 points under the status bar.
    const insets = initialWindowMetrics?.insets;
    const height = (initialWindowMetrics?.frame.height ?? Dimensions.get('window').height) - (insets?.top ?? 0) - (insets?.bottom ?? 0) - (Platform.OS === 'ios' ? 10 : 0);
    const small = height < 690;
    const scale = PixelRatio.getFontScale();
    const large = scale >= 1.6 ? 'xl' : scale >= 1.2 ? 'l' : '';
    const wide = WIDE_FREE.has(lang);
    const tight = WIDE_PLANS.has(lang);
    // The table scrolls: a row height that cuts the last row in view through its text shows that it goes on.
    const legalWraps = values.legal_im.length > (WIDE_SCRIPTS.has(lang) ? 46 : 56);
    const room = height - (small ? 439 : 448) - (legalWraps ? 16 : 0);
    const cut = (row: number) => Math.abs(((room / row) % 1) - 0.5);
    const row = (small ? [38, 35, 41] : [46, 44, 48, 50]).reduce((a, b) => (cut(b) < cut(a) ? b : a));

    const flag = (on: boolean) => (on ? '1' : '');
    Object.assign(values, {
        app_text: '1',
        // A subscriber opens on the plan they could move to, everyone else on Individual by the month.
        start: !mine ? (tier === 'professional' ? 'py' : pays ? 'pm' : 'im') : mine === 'im' ? 'pm' : 'py',
        mine: mine ?? '',
        sub: flag(pays),
        phone_ai: flag(phoneAi && !pays),
        live_paid: flag(!freeHasLiveChat()),
        small: flag(small),
        wide: flag(wide),
        tight: flag(tight),
        row: pays && (tight || TALL_LABELS.has(lang)) ? '52' : String(row),
        text: large && (small || wide || tight) ? 'xl' : large,
        // Android enlarges the text by itself.
        grow: Platform.OS === 'ios' ? large : '',
    });
    return Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { type: 'string', value }]));
}
