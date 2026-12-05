const { execSync } = require('child_process');

let gitCommit = 'unknown';
try {
  gitCommit = execSync('git rev-parse --short HEAD', {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim();
} catch {
  gitCommit = process.env.EAS_BUILD_GIT_COMMIT_HASH?.slice(0, 7) || 'unknown';
}

// Org / app identity is read from env at build time, falling back to the
// committed app.json values so a fresh checkout still has a valid shape. A
// forker either runs `eas init` + edits app.json directly, or sets these env
// vars (see .env.example "EAS / build" section). After changing native
// identity (bundle/package/name/scheme), run `npx expo prebuild --clean` to
// regenerate /ios and /android from this config.
// The App Store lists an app's languages from the .lproj folders in its build, not from the store
// text, so each app locale (lib/locales, Apple's codes) gets one, carrying only the app's own name.
const IOS_LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'ru', 'th', 'tr', 'uk', 'vi', 'zh-Hans', 'zh-Hant',
  // The 40 ML Kit languages added later, in Apple's codes: Norwegian is nb, Filipino is fil.
  'af', 'be', 'bg', 'bn', 'ca', 'cs', 'cy', 'da', 'el', 'eo', 'et', 'fa', 'fi', 'fil', 'ga', 'gl', 'gu', 'he', 'hr', 'ht', 'hu', 'is', 'ka', 'kn', 'lt', 'lv', 'mk', 'mr', 'ms', 'mt', 'nb', 'ro', 'sk', 'sl', 'sq', 'sv', 'sw', 'ta', 'te', 'ur'];

module.exports = ({ config }) => {
  const owner = process.env.EXPO_OWNER || config.owner;
  const projectId =
    process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  const updatesUrl = projectId
    ? `https://u.expo.dev/${projectId}`
    : config.updates?.url;

  const name = process.env.APP_NAME || config.name;
  const slug = process.env.APP_SLUG || config.slug;
  const scheme = process.env.APP_SCHEME || config.scheme;

  const bundleIdentifier =
    process.env.APP_BUNDLE_ID || config.ios?.bundleIdentifier;
  const androidPackage = process.env.APP_PACKAGE || config.android?.package;
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_FILE || config.android?.googleServicesFile;

  const sentryOrg = process.env.SENTRY_ORG || 'mera-app';
  const sentryProject = process.env.SENTRY_PROJECT || 'mera-app';

  // Rewrite the @sentry/react-native/expo plugin tuple so org/project follow
  // env vars; everything else in the plugins array is left untouched.
  const plugins = (config.plugins || []).map((plugin) => {
    if (
      Array.isArray(plugin) &&
      plugin[0] === '@sentry/react-native/expo' &&
      plugin[1] &&
      typeof plugin[1] === 'object'
    ) {
      return [
        plugin[0],
        {
          ...plugin[1],
          organization: sentryOrg,
          project: sentryProject,
        },
      ];
    }
    return plugin;
  });

  const result = {
    ...config,
    name,
    slug,
    scheme,
    owner,
    plugins,
    updates: {
      ...config.updates,
      url: updatesUrl,
    },
    // iOS only: an Android build writes every locale key to strings.xml, and a key missing from the
    // default locale fails the release lint (ExtraTranslation).
    locales: Object.fromEntries(IOS_LOCALES.map((l) => [l, { ios: { CFBundleDisplayName: name } }])),
    ios: {
      ...config.ios,
      bundleIdentifier,
      infoPlist: { ...config.ios?.infoPlist, CFBundleLocalizations: IOS_LOCALES, CFBundleDevelopmentRegion: 'en' },
    },
    android: {
      ...config.android,
      package: androidPackage,
      googleServicesFile,
    },
    extra: {
      ...config.extra,
      gitCommit,
      eas: {
        ...config.extra?.eas,
        projectId,
      },
    },
  };

  if (process.env.EXPO_PUBLIC_E2E !== '1') return result;

  const loopback = ['localhost', '127.0.0.1', '10.0.2.2'];
  const isLoopback = (value) => {
    try {
      return loopback.includes(new URL(value).hostname);
    } catch {
      return false;
    }
  };
  if (
    ![
      process.env.EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT,
      process.env.EXPO_PUBLIC_AUTH_ENDPOINT,
      process.env.EXPO_PUBLIC_INFERENCE_ENDPOINT,
    ].every(isLoopback)
  ) {
    throw new Error('[app.config] EXPO_PUBLIC_E2E=1 needs loopback endpoints');
  }

  // A release APK blocks cleartext traffic, and expo-updates checks natively
  // before JS runs, so both are switched off in config rather than in code.
  const e2eAndroid = { ...result.android, package: 'com.mera.news.e2e' };
  delete e2eAndroid.googleServicesFile;
  // The e2e APK is another package: it must not claim mera.news/add links (App Links).
  delete e2eAndroid.intentFilters;
  return {
    ...result,
    scheme: 'meraapp-e2e',
    android: e2eAndroid,
    updates: { ...result.updates, enabled: false, checkAutomatically: 'NEVER' },
    plugins: result.plugins.map((plugin) =>
      Array.isArray(plugin) && plugin[0] === 'expo-build-properties'
        ? [
            plugin[0],
            {
              ...plugin[1],
              android: {
                ...plugin[1]?.android,
                usesCleartextTraffic: true,
                // ponytail: no R8 in the e2e APK. It ran out of a 2 GB heap
                // and costs ~25 min; R8/proguard regressions stay the EAS
                // preview build's job.
                enableMinifyInReleaseBuilds: false,
                enableShrinkResourcesInReleaseBuilds: false,
              },
            },
          ]
        : plugin,
    ),
  };
};
