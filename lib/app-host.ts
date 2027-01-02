// The app's side of mera-news-client: everything the client takes from its host, then the
// registration. index.js imports this file first, before anything that reaches the client, because
// about 30 client modules read the platform while they load (the database, config/endpoints).
//
// Every member that holds a module requires it when it is read, never at the top of this file:
// - nearly every app module imports the client's logger, stores or endpoints, so importing one here
//   would load a client module before registerPlatform runs and throw PlatformNotRegisteredError at
//   launch, on every device;
// - Jest loads this file once per test file, before that file's jest.mock calls register, so a module
//   captured at import would bypass the test's mock. The facades read the host at call time, so a
//   require here costs nothing after the first one.
import { registerPlatform, type OnDeviceModel, type PlatformHost } from '@/lib/platform';
import type { DecisionRequest } from 'llama.rn';

/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * A third-party module, required on its first read and kept. The first read happens while the
 * client runs (in Jest, after the test file's jest.mock), and a late call, such as a log line after
 * Jest has torn the file down, still gets the module, as a top-level import would.
 */
function kept<T>(load: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= load());
}

const reactNative = kept(() => require('react-native'));
const keepAwake = kept(() => require('expo-keep-awake'));
const updates = kept(() => require('expo-updates'));
const sentry = kept(() => require('@sentry/react-native'));
const expoFetch = kept(() => require('expo/fetch').fetch as typeof globalThis.fetch);
const netInfo = kept(() => require('@react-native-community/netinfo').default);
const asyncStorage = kept(() => require('@react-native-async-storage/async-storage').default);
const localization = kept(() => require('expo-localization'));
const sqliteAdapter = kept(() => require('@nozbe/watermelondb/adapters/sqlite').default);
const fileSystem = kept(() => require('expo-file-system'));

const toolkit = (): typeof import('@/lib/mera-protocol-toolkit') => require('@/lib/mera-protocol-toolkit');
const authClient = (): typeof import('@/lib/auth-client') => require('@/lib/auth-client');
const breaker = (): typeof import('@/lib/auth-failure-breaker') => require('@/lib/auth-failure-breaker');
const translation = (): typeof import('@/lib/translation-service') => require('@/lib/translation-service');

const onDeviceModel: OnDeviceModel = {
  infer: (params) => toolkit().infer(params),
  inferStream: (params, signal) => toolkit().inferStream(params, signal),
  inferStructured: <T,>(params: Parameters<OnDeviceModel['inferStructured']>[0]) => toolkit().inferStructured<T>(params),
  decide: <R extends DecisionRequest>(request: R) => toolkit().decide(request),
  contextSize: (engine) => toolkit().contextSize(engine),
  resetContext: () => toolkit().resetContext(),
  getTextEngine: () => toolkit().getTextEngine(),
};

/** The app's own entries in hydrateAllStores; each one settles on its own and a failure is reported. */
async function hydrateAppState(): Promise<void> {
  const results = await Promise.allSettled([
    require('@/lib/stores/display-prefs-store').useDisplayPrefsStore.getState().hydrate(),
    require('@/lib/stores/text-scale-store').useTextScaleStore.getState().hydrate(),
    require('@/lib/stores/startup-tab-store').useStartupTabStore.getState().hydrate(),
    require('@/lib/stores/browser-settings-store').useBrowserSettingsStore.getState().hydrate(),
    // Server headline titles, so they are there before the Feed is drawn. Never rejects.
    require('@/lib/headline-titles/headline-title-store').hydrateHeadlineTitles(),
    // The memoised page-order load, the same promise the startup gate awaits. Never rejects.
    require('@/lib/navigation/page-order').loadPageOrders(),
    // The Mera button's saved corner, so the button never paints in the default corner and jumps.
    require('@/components/custom/mera-button/corner').hydrateMeraButtonCorner(),
    // The Feed's Show and minimap rows, the same memoised load the startup gate awaits.
    require('@/components/custom/feed/feed-view-prefs').loadFeedViewPrefs(),
    // The backup preferences mirror, then the OS task re-synced to the hydrated cadence: the only
    // moment the cadence is known to be right. Never rejects.
    // The trial's end and the last resolved tier, so Mera AI access is answered before billing is.
    require('@/lib/subscription/use-mera-ai').hydrateMeraAi(),
    require('@/lib/backup/backup-settings')
      .hydrateBackupSettings()
      .then(() => require('@/lib/background/backup-task').syncBackupTaskRegistration())
      .catch(() => undefined),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      require('@/lib/logger').default.captureException(result.reason, {
        tags: { module: 'hydrate-stores', step: 'hydrate-entry' },
      });
    }
  }
}

/** The app's own state, cleared after the client has emptied the database and its stores. */
async function resetAppState(): Promise<void> {
  require('@/lib/stores/subscription-store').useSubscriptionStore.getState().reset();
  require('@/lib/subscription/use-mera-ai').resetMeraAi();
  require('@/lib/backup/backup-settings').resetBackupSettingsMirror();
  // The previous account's reminder must not fire for the next one.
  await require('@/lib/subscription/trial').scheduleTrialNotice(null);
  require('@/lib/stores/startup-tab-store').useStartupTabStore.getState().reset();
  require('@/lib/stores/browser-settings-store').useBrowserSettingsStore.getState().reset();
  require('@/lib/browser/browser-state').resetSiteVisits();
  // Page orders: the rows went with the database, so the memory copy and the memoised load go too,
  // or the next account opens tabs in this one's order.
  require('@/lib/navigation/page-order').resetPageOrders();
  require('@/lib/setup/setup-store').endSetup();
  // The nav shell's memory: which page is on screen and a page jump still waiting for its tab.
  require('@/components/custom/nav/current-surface').resetCurrentSurface();
  require('@/components/custom/nav/navigate-to-page').resetPendingPage();
  require('@/components/custom/mera-button/corner').resetMeraButtonCorner();
  require('@/components/custom/feed/feed-view-prefs').resetFeedViewPrefs();
  // The previous account's cached query results. clearStore, not resetStore: resetStore refetches
  // every active query, which would fire the outgoing screens' queries mid-logout with no session.
  // A failure must not skip the tier clear below.
  await require('@/lib/apollo-client')
    .default.clearStore()
    .catch((error: unknown) =>
      require('@/lib/logger').default.captureException(error, { tags: { module: 'app-host', step: 'apollo-clear' } }),
    );
  require('@/lib/headline-titles/headline-title-store').resetHeadlineTitles();
  // The Explore tabs row went with the database. Written empty here, behind any move still running.
  await require('@/lib/explore/publication-tabs').resetPublicationTabs();
  // LAST, and deliberately so: the device's memory of its last resolved subscription tier. Without
  // it, user B on user A's device inherits A's tier and walks past the pre-onboarding entitlement
  // gate as a subscriber. The tier is written by a fire-and-forget `recordResolvedTier()` that reads
  // the subscription store, so a straggler from a gate pass already in flight at logout could
  // re-write the outgoing user's tier until every reset above has run. Explicit rather than relying
  // on `unsafeResetDatabase()` dropping the row: this is the line a future reader greps for.
  await require('@/lib/subscription/last-known-tier').clearLastKnownTier();
  // After every reset: mounted hooks read the empty database again.
  require('@/lib/stores/wipe-epoch').noteWipe();
}

/** Development only: keeps the plaintext of an inference job under Documents/prompt-dumps. */
function devDump(fileName: string, text: string): void {
  const { Directory, File, Paths } = fileSystem();
  const dir = new Directory(Paths.document, 'prompt-dumps');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, fileName);
  file.create();
  file.write(text);
}

const host: PlatformHost = {
  isDev: __DEV__,
  // Literal reads only: Metro inlines `process.env.EXPO_PUBLIC_X` written out in full, never a
  // computed key. Read on each access, so a test's change is seen. Exactly the keys the client
  // reads; never the test-account token.
  get env() {
    return {
      EXPO_PUBLIC_INFERENCE_ENDPOINT: process.env.EXPO_PUBLIC_INFERENCE_ENDPOINT,
      EXPO_PUBLIC_AUTH_ENDPOINT: process.env.EXPO_PUBLIC_AUTH_ENDPOINT,
      EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT: process.env.EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT,
      EXPO_PUBLIC_DEV_RESTORE_TEST: process.env.EXPO_PUBLIC_DEV_RESTORE_TEST,
      EXPO_PUBLIC_DUMP_QUERY_FOR_DEBUGGING: process.env.EXPO_PUBLIC_DUMP_QUERY_FOR_DEBUGGING,
      EXPO_PUBLIC_FORCE_UPDATE_IN_DEV: process.env.EXPO_PUBLIC_FORCE_UPDATE_IN_DEV,
      EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
      EXPO_PUBLIC_INTERCOM_ANDROID_KEY: process.env.EXPO_PUBLIC_INTERCOM_ANDROID_KEY,
      EXPO_PUBLIC_INTERCOM_APP_ID: process.env.EXPO_PUBLIC_INTERCOM_APP_ID,
      EXPO_PUBLIC_INTERCOM_IOS_KEY: process.env.EXPO_PUBLIC_INTERCOM_IOS_KEY,
      EXPO_PUBLIC_RESTART_DEBUG: process.env.EXPO_PUBLIC_RESTART_DEBUG,
      EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
      EXPO_PUBLIC_REVENUECAT_API_KEY: process.env.EXPO_PUBLIC_REVENUECAT_API_KEY,
      EXPO_PUBLIC_REVENUECAT_IOS_KEY: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
      EXPO_PUBLIC_SHOW_EXTRACTED_METADATA_IN_DEV: process.env.EXPO_PUBLIC_SHOW_EXTRACTED_METADATA_IN_DEV,
      EXPO_PUBLIC_VERBOSE_LOGS: process.env.EXPO_PUBLIC_VERBOSE_LOGS,
    };
  },

  get appState() {
    return reactNative().AppState;
  },
  devReload: (reason) => reactNative().DevSettings.reload(reason),
  get keepAwake() {
    return keepAwake();
  },
  get updates() {
    return updates();
  },
  getCurrentPathname: () => require('@/lib/nav-state').getCurrentPathname(),
  captureSpot: () => require('@/lib/navigation/resume-spot').captureSpot(),

  get sentry() {
    return sentry();
  },
  submitFeatureRequest: (title, summary) => require('@/lib/feedback').submitFeatureRequest(title, summary),
  devDump,

  get fetch() {
    return expoFetch();
  },
  isRequestTimeoutError: (error) => require('@/lib/apollo-fetch').isRequestTimeoutError(error),
  get netInfo() {
    return netInfo();
  },

  get asyncStorage() {
    return asyncStorage();
  },
  get secureStore() {
    return require('@/lib/utils/secure-store-adapter').secureStore;
  },
  getLocales: () => localization().getLocales(),

  auth: {
    getJwtToken: () => authClient().getJwtToken(),
    // The client calls this only after the gateway refused a token.
    invalidateJwtCache: () => authClient().dropRefusedJwt(),
    getCookie: () => authClient().authClient.getCookie(),
    recordAuthFailure: () => breaker().recordAuthFailure(),
    onAppForeground: () => breaker().onAppForeground(),
    onNetworkReconnect: () => breaker().onNetworkReconnect(),
  },
  get apolloClient() {
    return require('@/lib/apollo-client').default;
  },
  createDatabaseAdapter: (options) => {
    const SQLiteAdapter = sqliteAdapter();
    return new SQLiteAdapter(options);
  },

  get i18n() {
    return require('@/lib/i18n').default;
  },
  applyLanguage: (lang) => require('@/lib/i18n').applyLanguage(lang),
  canTranslateIntoLanguage: (lang, osMajor) => translation().canTranslateIntoLanguage(lang, osMajor),
  clearTranslationFailuresFor: (lang) => translation().clearTranslationFailuresFor(lang),
  setLateTranslationSink: (sink) => translation().setLateTranslationSink(sink),
  bumpTranslationEpoch: (reason) => require('@/lib/translation-queue').bumpTranslationEpoch(reason),

  showNotifiedToast: (row, opts) => require('@/lib/toast-manager').toastManager.showNotifiedRowToast(row, opts),
  showDialog: (options) => require('@/lib/dialog').showDialog(options),
  hapticLight: () => require('@/lib/haptics').hapticLight(),

  onDeviceModel,

  recordForeground: (at) => require('@/lib/background/bg-refresh-settings').recordForeground(at),
  runKeychainAccessibilityMigration: () =>
    require('@/lib/utils/keychain-accessibility-migration').runKeychainAccessibilityMigration(),
  // Absent is allowed; here Free is off. `unknown` allows: the gateway refuses a Free account itself. Not
  // while the reader's own switch is unread: every entry loads it first (`hydrateMeraAi`), and this is for
  // one that does not.
  meraAiAllowed: () =>
    require('@/lib/subscription/mera-ai-choice').meraAiChoice.read &&
    require('@/lib/subscription/use-mera-ai').getMeraAi() !== 'off',
  // The reader's own switch only, never the plan. Unread counts as off, as above.
  meraAiSwitchedOff: () =>
    !require('@/lib/subscription/mera-ai-choice').meraAiChoice.read ||
    require('@/lib/stores/subscription-store').useSubscriptionStore.getState().aiOff,
  explainerPlanCopy: () => require('@/lib/config/explainer-plan-copy').currentExplainerPlanCopy(),
  onMeraAiBlocked: (from) => require('@/lib/subscription/mera-ai-navigation').routeBlockedEntry(from),
  hydrateHostState: hydrateAppState,
  resetHostState: resetAppState,
};

registerPlatform(host);

/**
 * Lends the client the phone's own X25519 (modules/mera-x25519), once it has answered the first RFC 7748
 * section 5.2 vector correctly. Silent otherwise: an older build has no module, and JS answers there.
 * index.js calls it, not this file, so Jest does not load the native lookup before every test file.
 */
export function lendNativeX25519(): void {
  try {
    const native: { x25519(secret: Uint8Array, publicKey: Uint8Array): Uint8Array } | null =
      require('expo-modules-core').requireOptionalNativeModule('MeraX25519');
    if (!native) return;
    const { bytesToHex, hexToBytes, setNativeX25519 } =
      require('@/lib/e2ee/e2ee-crypto') as typeof import('@/lib/e2ee/e2ee-crypto');
    const x25519 = (secret: Uint8Array, publicKey: Uint8Array) => native.x25519(secret, publicKey);
    const answer = x25519(
      hexToBytes('a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4'),
      hexToBytes('e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c'),
    );
    if (bytesToHex(answer) === 'c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552') {
      setNativeX25519(x25519);
    }
  } catch {
    // The module refused the vector: JS keeps answering.
  }
}

/**
 * The switch of the native secp256k1. On since it passed on real phones, an iPhone and an Android. False sends
 * RedPill back to JS: nothing calls the library then, and Android does not load it. An over-the-air update can turn it.
 */
export const REDPILL_NATIVE: boolean = true;

/**
 * The same for secp256k1, the RedPill envelope's curve: the module's bundled libsecp256k1 (mera_secp256k1.c)
 * is lent once it has answered Wycheproof's ecdh_secp256k1_test case 1 correctly, y included.
 */
export function lendNativeSecp256k1(on = REDPILL_NATIVE): void {
  if (!on) return;
  try {
    const native: { secp256k1(secret: Uint8Array, publicKey: Uint8Array): Uint8Array } | null =
      require('expo-modules-core').requireOptionalNativeModule('MeraX25519');
    if (!native) return;
    const { bytesToHex, hexToBytes, setNativeSecp256k1 } =
      require('@/lib/e2ee/e2ee-crypto') as typeof import('@/lib/e2ee/e2ee-crypto');
    const secp256k1 = (secret: Uint8Array, publicKey: Uint8Array) => native.secp256k1(secret, publicKey);
    const answer = secp256k1(
      hexToBytes('f4b7ff7cccc98813a69fae3df222bfe3f4e28f764bf91b4a10d8096ce446b254'),
      hexToBytes(
        '04d8096af8a11e0b80037e1ee68246b5dcbb0aeb1cf1244fd767db80f3fa27da2b396812ea1686e7472e9692eaf3e958e50e9500d3b4c77243db1f2acd67ba9cc4',
      ),
    );
    if (
      bytesToHex(answer) ===
      '04544dfae22af6af939042b1d85b71a1e49e9a5614123c4d6ad0c8af65baf87d650cc66ebf9eac44ef70ba76e9017c83afd19f6b7f522c60d76eed90b8a46ae738'
    ) {
      setNativeSecp256k1(secp256k1);
    }
  } catch {
    // The module refused the vector, or an older build has only X25519: JS keeps answering.
  }
}
