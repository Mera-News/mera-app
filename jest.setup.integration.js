// Setup for the `integration` Jest project: real stores, MSW, an in-memory
// WatermelonDB, stateful storage and real SHA-256. Only native edges are mocked.

// 1. Env. Loopback so a stray un-intercepted request can never leave the machine.
process.env.EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT = 'http://127.0.0.1:8790';
process.env.EXPO_PUBLIC_AUTH_ENDPOINT = 'http://127.0.0.1:8790';
process.env.EXPO_PUBLIC_INFERENCE_ENDPOINT = 'http://127.0.0.1:8790';
process.env.EXPO_PUBLIC_REVENUECAT_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_API_KEY || 'test_rc_key';
delete process.env.EXPO_PUBLIC_E2E;

// 2. Native-edge mocks shared with the legacy project.
require('./jest.setup.native.js');

// 2b. expo-constants with the enums real expo-linking reads (the legacy mock in
// jest.setup.native.js has none, so expo-linking threw on ExecutionEnvironment.StoreClient,
// and better-auth's expo client reaches expo-linking). 'standalone' = a release build.
// doMock, not mock: babel hoists jest.mock above the require of jest.setup.native.js, whose
// own expo-constants mock would then win.
jest.doMock('expo-constants', () => {
  const ExecutionEnvironment = { Bare: 'bare', Standalone: 'standalone', StoreClient: 'storeClient' };
  const AppOwnership = { Expo: 'expo' };
  const Constants = {
    executionEnvironment: ExecutionEnvironment.Standalone,
    appOwnership: null,
    expoConfig: {
      scheme: 'exampleapp',
      slug: 'exampleapp',
      extra: { eas: { projectId: '00000000-0000-0000-0000-000000000000' } },
    },
  };
  return { __esModule: true, default: Constants, ExecutionEnvironment, AppOwnership };
});

// 2c. expo-router with the navigation calls services make (logout calls canDismiss/dismissAll
// inside a try, so a missing one silently skips the wipe that follows). Integration only, by
// doMock for the same hoisting reason as expo-constants; the legacy mock stays as it was.
jest.doMock('expo-router', () => {
  const nav = () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    dismiss: jest.fn(),
    dismissAll: jest.fn(),
    dismissTo: jest.fn(),
    canDismiss: jest.fn(() => false),
    canGoBack: jest.fn(() => false),
    setParams: jest.fn(),
  });
  return {
    __esModule: true,
    router: nav(),
    useRouter: jest.fn(() => nav()),
    usePathname: jest.fn(() => '/'),
    useLocalSearchParams: jest.fn(() => ({})),
    useGlobalSearchParams: jest.fn(() => ({})),
    useSegments: jest.fn(() => []),
    useFocusEffect: jest.fn(),
    // Navigation hooks and theme: the real ones from the react-navigation entry (expo-router's root is ESM).
    ...(({ useIsFocused, useNavigation, useRoute, ThemeProvider, DarkTheme, DefaultTheme }) => ({
      useIsFocused,
      useNavigation,
      useRoute,
      ThemeProvider,
      DarkTheme,
      DefaultTheme,
    }))(jest.requireActual('expo-router/react-navigation')),
  };
});

// 2d. expo-web-browser with the real presentation-style values and the Android Custom Tabs query
// lib/web-browser-utils.ts calls. Integration only (doMock): the legacy mock is shared and stays.
jest.doMock('expo-web-browser', () => ({
  __esModule: true,
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
  dismissBrowser: jest.fn(),
  getCustomTabsSupportingBrowsersAsync: jest.fn(() =>
    Promise.resolve({ browserPackages: [], servicePackages: [], preferredBrowserPackage: null, defaultBrowserPackage: null }),
  ),
  WebBrowserPresentationStyle: {
    FULL_SCREEN: 'fullScreen',
    PAGE_SHEET: 'pageSheet',
    FORM_SHEET: 'formSheet',
    CURRENT_CONTEXT: 'currentContext',
    OVER_FULL_SCREEN: 'overFullScreen',
    OVER_CURRENT_CONTEXT: 'overCurrentContext',
    POPOVER: 'popover',
    AUTOMATIC: 'automatic',
  },
}));

// 2e. llama.rn as the shared native mock, except toggleNativeLog resolves: the real
// modelManager.initBaseModel chains .catch on it. Scripted behaviour per test comes from
// installLlama (test/helpers/llama.ts). Integration only (doMock); legacy keeps its mock.
jest.doMock('llama.rn', () => ({
  initLlama: jest.fn(),
  releaseAllLlama: jest.fn(),
  loadLlamaModelInfo: jest.fn(() => Promise.resolve({})),
  toggleNativeLog: jest.fn(() => Promise.resolve()),
  addNativeLogListener: jest.fn(() => ({ remove: jest.fn() })),
}));

// 2f. react-native-gesture-handler's own Jest mocks: its button components pull a native-component
// spec Jest cannot parse ("Unexpected token 'export'"), reached through components/ui/bottom-sheet.
require('react-native-gesture-handler/jestSetup');
// Its mocks touch RN's Switch, whose native-component specs hit the same codegen "export" parse
// error as the scroll-content spec above; host-component strings stand in.
jest.mock('react-native/Libraries/Components/Switch/AndroidSwitchNativeComponent', () => ({
  __esModule: true,
  default: 'AndroidSwitch',
  Commands: { setNativeValue: jest.fn() },
}));
jest.mock('react-native/Libraries/Components/Switch/SwitchNativeComponent', () => ({
  __esModule: true,
  default: 'Switch',
  Commands: { setValue: jest.fn() },
}));

// 2g. expo-haptics: a native edge with no JS fallback; the share flows import it dynamically.
jest.mock('expo-haptics', () => ({
  __esModule: true,
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' },
  AndroidHaptics: { Confirm: 'confirm', Reject: 'reject', Long_Press: 'long-press', Virtual_Key: 'virtual-key' },
}));

// 3. expo-translate-text: identity translation, same export names as the package.
jest.mock('expo-translate-text', () => {
  class TranslationError extends Error {}
  return {
    __esModule: true,
    TranslationError,
    onTranslateTask: jest.fn(async ({ input, targetLangCode }) => ({
      translatedTexts: input,
      sourceLanguage: null,
      targetLanguage: targetLangCode ?? 'en',
    })),
    onTranslateSheet: jest.fn(async ({ input }) => input),
  };
});

// 4-5. Stateful storage (cleared in the per-test reset below).
jest.mock('expo-secure-store', () => require('./test/helpers/storage').secureStoreModule);
jest.mock(
  '@react-native-async-storage/async-storage',
  () => require('./test/helpers/storage').asyncStorageModule,
);

// 6. expo-crypto with real SHA-256 and real randomness, same constant values as
// the package (node_modules/expo-crypto/build/Crypto.types.js).
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('node:crypto');
  const CryptoDigestAlgorithm = {
    SHA1: 'SHA-1',
    SHA256: 'SHA-256',
    SHA384: 'SHA-384',
    SHA512: 'SHA-512',
    MD2: 'MD2',
    MD4: 'MD4',
    MD5: 'MD5',
  };
  const CryptoEncoding = { HEX: 'hex', BASE64: 'base64' };
  return {
    __esModule: true,
    CryptoDigestAlgorithm,
    CryptoEncoding,
    digestStringAsync: async (alg, data, opts) =>
      nodeCrypto
        .createHash(alg.toLowerCase().replace('-', ''))
        .update(data)
        .digest(opts?.encoding === CryptoEncoding.BASE64 ? 'base64' : 'hex'),
    getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
    getRandomBytesAsync: async (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
    randomUUID: () => nodeCrypto.randomUUID(),
  };
});

// 7. In-memory DB: the real lib/database/index.ts runs on a LokiJS adapter.
jest.mock(
  '@nozbe/watermelondb/adapters/sqlite',
  () => require('./test/helpers/memory-sqlite-adapter'),
);

// 7b. WatermelonDB's WorkQueue starts each queued DB operation with setTimeout(0)
// (Database/WorkQueue.js:116, `_executeNext` after `this._queue.shift()`). On the strict fake clock
// alone, concurrent writes stall until a test moves time, and a write still queued at test end
// wedges every later resetDatabase. On real timers alone, a test that drives with bare
// jest.advanceTimersByTimeAsync no longer runs DB work in step. So that one call is set on both
// clocks and runs once, on whichever fires first. Every other timer is untouched. If an upgrade
// changes that line, setup throws instead of silently falling back to the wedge.
// The queue's 1.5 s "stuck queue" warning timer is set on every write queued behind another and is
// never cleared, so a file ending within 1.5 s of one left its worker alive past the end and jest
// force-exited it. That timer runs on the real clock, unref'd, so it never holds a worker open.
jest.doMock('@nozbe/watermelondb/Database/WorkQueue', () => {
  const path = require('path');
  const file = require.resolve('@nozbe/watermelondb/Database/WorkQueue');
  const source = require('fs').readFileSync(file, 'utf8');
  const call = /setTimeout\((function \(\) \{\s*return _this2\._executeNext\(\);\s*\}), 0\)/g;
  const found = source.match(call)?.length ?? 0;
  if (found !== 1) {
    const { version } = require('@nozbe/watermelondb/package.json');
    throw new Error(
      `jest.setup.integration.js 7b: expected one setTimeout(_executeNext, 0) in ${file} ` +
        `(@nozbe/watermelondb ${version}), found ${found}. Re-check the WorkQueue patch.`,
    );
  }
  const { setTimeout: realSetTimeout } = jest.requireActual('timers');
  const bothClocks = (fn) => {
    let ran = false;
    const once = () => {
      if (!ran) {
        ran = true;
        fn();
      }
    };
    realSetTimeout(once, 0);
    return setTimeout(once, 0);
  };
  const stuckWarning = /setTimeout\((function \(\) \{\s*var queue = _this\._queue;)/g;
  if ((source.match(stuckWarning)?.length ?? 0) !== 1) {
    throw new Error(`jest.setup.integration.js 7b: expected one stuck-queue warning timer in ${file}. Re-check the WorkQueue patch.`);
  }
  const unrefTimeout = (fn, ms) => {
    const t = realSetTimeout(fn, ms);
    t.unref?.();
    return t;
  };
  const mod = { exports: {} };
  const load = (p) => jest.requireActual(p.startsWith('.') ? path.join(path.dirname(file), p) : p);
  const patched = source.replace(call, '__bothClocks($1)').replace(stuckWarning, '__unrefTimeout($1');
  new Function('exports', 'require', 'module', '__bothClocks', '__unrefTimeout', patched)(mod.exports, load, mod, bothClocks, unrefTimeout);
  return mod.exports;
});

// 8. Drivable AppState (replaces RN's own jest mock for this path).
jest.mock('react-native/Libraries/AppState/AppState', () => ({
  __esModule: true,
  default: require('./test/helpers/app-state').appStateModule,
}));

// 9. Reanimated (its native worklets part cannot initialise in Node), safe area.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
// RN's codegen babel plugin leaves an `export var __INTERNAL_VIEW_CONFIG` in these
// native-component specs under Jest ("Unexpected token 'export'" / "Must use import
// to load ES Module"), and reanimated's ScrollView and RNGH 3 pull them in.
// Host-component strings stand in. Mocked by absolute path: RN 0.88's exports map
// hides src/private from the resolver, and RNGH 3 resolves its specs as .ts.
const NATIVE_COMPONENT_SPECS = {
  'react-native/src/private/components/scrollview/specs/AndroidHorizontalScrollContentViewNativeComponent.js':
    'AndroidHorizontalScrollContentView',
  'react-native/src/private/components/activityindicator/specs/ActivityIndicatorViewNativeComponent.js':
    'ActivityIndicatorView',
  'react-native-gesture-handler/lib/module/specs/RNGestureHandlerButtonNativeComponent.ts': 'RNGestureHandlerButton',
  'react-native-gesture-handler/lib/module/specs/RNGestureHandlerDetectorNativeComponent.ts': 'RNGestureHandlerDetector',
  'react-native-gesture-handler/lib/module/specs/RNGestureHandlerRootViewNativeComponent.ts': 'RNGestureHandlerRootView',
  'react-native-reanimated/src/specs/SharedTransitionBoundaryNativeComponent.ts': 'SharedTransitionBoundary',
  'react-native-reanimated/lib/module/specs/SharedTransitionBoundaryNativeComponent.ts': 'SharedTransitionBoundary',
};
for (const [spec, host] of Object.entries(NATIVE_COMPONENT_SPECS)) {
  // doMock: the hoisted jest.mock cannot close over the loop variable.
  jest.doMock(require('path').join(__dirname, 'node_modules', spec), () => ({ __esModule: true, default: host }));
}
// Reanimated 4.7 under Jest picks JSReanimated (IS_JEST) but, on the native
// platform jest-expo resolves, still runs initializers.native.ts, whose
// setCSSEventHandler call throws in JSReanimated. Its only export is skipped.
jest.doMock(require('path').join(__dirname, 'node_modules/react-native-reanimated/src/initializers.native.ts'), () => ({
  initializeReanimatedModule: () => {},
}));
// The mock hands makeMutable's initial value back, so a clock made outside React had no `.value`.
// Set on the mock itself, for the suites that build their own by spreading it. In a factory: loading it here would load
// React Native before a suite's own mocks of it are in place.
jest.mock('react-native-reanimated/mock', () => Object.assign(jest.requireActual('react-native-reanimated/mock'), { makeMutable: (value) => ({ value }) }));
jest.mock('react-native-reanimated', () => ({
  ...require('react-native-reanimated/mock'),
  useComposedEventHandler: () => () => {},
}));
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

// 9b. RNTL's waitFor / findBy default (1 s) times out under a loaded full run; 5 s everywhere.
require('@testing-library/react-native').configure({ asyncUtilTimeout: 5000 });

// 10. Console.
global.console = {
  ...console,
  error: jest.fn(),
  warn: jest.fn(),
  log: jest.fn(),
};

// 11. MSW lifecycle. An unhandled request is recorded and fails the test in afterEach.
// listen() runs at setup load, BEFORE the test file's imports: better-auth captures
// globalThis.fetch when createAuthClient runs (lib/auth-client.ts at import), so a module
// loaded before the patch would send real requests that MSW never sees. Guarded by
// test/integration/harness/fetch-capture.test.ts.
const { server, unhandled } = require('./test/helpers/msw');
server.listen({ onUnhandledRequest: (req) => unhandled.push(`${req.method} ${req.url}`) });
// 11a. The app's platform host registers itself on import. It must run after MSW listens (the auth
// client it reaches binds fetch) and before anything loads a mera-news-client module, which throws
// PlatformNotRegisteredError until a host is registered. A fresh registry (jest.isolateModules,
// jest.resetModules) has no host: a test that loads client code there requires it again first.
require('./lib/app-host');
// Each test starts as an app already launched, its stored Mera AI switch read.
require('./lib/subscription/mera-ai-choice').meraAiChoice.read = true;
// Harness modules the hooks below call, loaded here at setup level: nothing is first required
// inside a hook (a module that registers hooks on load, such as @testing-library/react-native,
// fails the test when loaded there). The DB stays lazy so a test's own jest.mock still applies.
const { assertNoGatewayViolations } = require('./test/helpers/gateway');
const { resetStorage } = require('./test/helpers/storage');
const { resetScenario } = require('./test/mock-backend/scenario');
const { resetAuthState } = require('./test/mock-backend/auth');
const { resetGatewayState } = require('./test/mock-backend/gateway/handlers');
const { resetDatabase } = require('./test/helpers/db');
afterEach(() => {
  server.resetHandlers();
  jest.useRealTimers();
  const u = unhandled.splice(0);
  // E2EE contract breaks (cleartext tool keys, wrong headers, undecryptable envelopes) fail the
  // test; tests that plant one on purpose drain it with takeGatewayViolations().
  assertNoGatewayViolations();
  if (u.length) {
    throw new Error('Unhandled requests (add a handler or a server.use override):\n' + u.join('\n'));
  }
});
afterAll(() => server.close());
// A mute holds its purge on a 60 s timer, and a jest worker outlives the file that started it: left
// waiting, it fires in a later file against a torn-down module registry. Required inside the hook so
// the test file's own mocks apply; a file that made the module unloadable cannot have muted anything.
afterEach(() => {
  // A toast's 5 s dismiss timer holds the worker open the same way. Cleared first: closing a card runs
  // its onClosed, which may hold a purge the lines below then cancel.
  try {
    require('@/lib/toast/toast-queue').resetToastQueue?.();
  } catch {
    // Mocked away or unloadable in this file.
  }
  // A translation is written 1.5 s after it is read, which can be after the file has ended.
  try {
    require('@/lib/database/services/translation-cache-service').__resetTranslationCacheBufferForTests?.();
  } catch {
    // Mocked away or unloadable in this file.
  }
  let actions;
  try {
    actions = require('@/lib/database/services/publication-pref-ui-actions');
  } catch {
    return;
  }
  actions.cancelPendingPurges?.();
  try {
    require('@/lib/database/services/topic-decline-service').cancelPendingDeletes?.();
  } catch {
    // Not loaded in this file.
  }
});

// 12. Per-test reset.
beforeEach(async () => {
  resetStorage();
  resetScenario();
  resetAuthState();
  resetGatewayState();
  await resetDatabase();
});
