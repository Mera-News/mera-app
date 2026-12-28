# Building the app

## What you need

- Node.js 24.3 or newer, and npm
- iOS: a Mac with Xcode and CocoaPods
- Android: Android Studio
- A backend that meets the [requirements below](#backend)

## Steps

1. Clone and install:

   ```bash
   git clone https://github.com/Mera-News/mera-app
   cd mera-app
   npm install
   ```

2. Copy the settings template and fill in your three server addresses. The app stops at launch if one is missing.

   ```bash
   cp .env.example .env
   ```

3. For Android, put the `google-services.json` of your own Firebase project in the repository root. `google-services.json.example` shows the shape.

4. Build and run a development build. Expo Go cannot load the native modules.

   ```bash
   npm run ios      # or: npm run android
   ```

The `ios/` and `android/` folders are generated from `app.json` and `app.config.js`, and are not in the repository.

Sign-in uses App Attest on iOS and Play Integrity on Android, which a simulator or emulator does not have. Use a real phone, or give your sign-in server a test route of its own (`EXPO_PUBLIC_DEVICE_ATTEST_DEV_TOKEN` in `.env.example`, development builds only).

## Backend

The sign-in service and the app's GraphQL API are private. You need your own versions of both.

| Variable | What it must serve |
|---|---|
| `EXPO_PUBLIC_AUTH_ENDPOINT` | A Better Auth service: the `/api/auth/` routes, the device sign-in routes and `/api/auth/jwks`. |
| `EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT` | The app's GraphQL API. The app adds `/graphql`. |
| `EXPO_PUBLIC_INFERENCE_ENDPOINT` | The inference gateway: `/v1/chat/completions`, `/v1/chat/completions/batch`, `/v1/inference/jobs` and `/api/attestation/report`, plus `/v1/web-search` and `/v1/fact-check-claims` for search and fact checks. |

The gateway is public: [mera-inference-gateway](https://github.com/Mera-News/mera-inference-gateway). So is the news server, [mera-news-data-server](https://github.com/Mera-News/mera-news-data-server), which covers the news side of the GraphQL API.

The GraphQL contract is `schema.gql` in [mera-news-client](https://github.com/Mera-News/mera-news-client). To check your server's schema against the queries the app sends:

```bash
npm run check:schema -- path/to/your-schema.gql
```

## Optional services

`.env.example` lists every setting.

- **Sentry** for error reports. Left empty, nothing is reported.
- **RevenueCat** for subscriptions. Left empty, subscriptions and the paywall are off.
- **Intercom** for support messages. Left empty, support is a mail link.
- **Google Sign-In** client ids for Google Drive backup. The iOS one also appears in `app.json`.
- **Expo / EAS**: run `eas init` for your own project, or set `EXPO_OWNER` and `EAS_PROJECT_ID`.
- **Store submission**: your own Apple and Google Play accounts and keys.

## Before you publish a fork

A published fork, modified build or hosted service needs its own name and logos. See [TRADEMARK.md](../TRADEMARK.md).

- App name, slug and link scheme: `APP_NAME`, `APP_SLUG`, `APP_SCHEME`. The name must not contain "Mera".
- Bundle id and package: `APP_BUNDLE_ID`, `APP_PACKAGE`.
- Privacy policy, terms, support address and website: the `EXPO_PUBLIC_*` branding settings, read by `lib/config/branding.ts`.
- Icons and images in `assets/`, and the linked web domain in `app.json`.
- Your own Firebase project and push notification setup.

After changing the name, ids or scheme, run `npx expo prebuild --clean`.

## Day to day

Commands for development, builds, store submission and over-the-air updates are in [COMMANDS.md](../COMMANDS.md). Over-the-air updates cover JavaScript, styles and queries. A new native module, an SDK upgrade or a native setting needs a new build. `"private": true` in `package.json` is on purpose: it stops an accidental `npm publish`.
