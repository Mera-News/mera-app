# COMMANDS.md

Quick reference for the npm, Expo, and EAS commands used to develop, build, ship, and update **Mera** (`com.mera.news`).

> Project: EAS owner `perspient`, projectId `109fbed6-1099-4da9-bdb7-1e51363c1709`.
> Runtime version policy: `appVersion` (a native build is tied to the `version` in `app.json`).
> Build profiles & channels are defined in [eas.json](eas.json). App version currently `1.2.0`.

---

## 1. Local Development

```bash
npm install                  # Install dependencies (run after pulling / branch switch)
npm start                    # expo start: dev server, then press i / a / w
npm run ios                  # expo run:ios: build + run native iOS on simulator
npm run android              # expo run:android: build + run native Android on emulator
npm run web                  # expo start --web
```

Useful `expo start` flags:

```bash
npx expo start -c            # Clear Metro cache (fixes stale bundle / module-resolver issues)
npx expo start --tunnel      # Tunnel mode (test on a physical device off your LAN)
npx expo start --dev-client  # Start against a custom dev client build (not Expo Go)
```

## 2. Code Quality & Codegen

```bash
npm run lint                 # expo lint (ESLint)
npm run format               # prettier --write .
npm run format:check         # prettier --check .
npm run codegen              # GraphQL codegen: schema.gql → lib/generated/graphql-types.ts
npm run codegen:watch        # Codegen in watch mode
npm test                     # Jest
npm run test:watch           # Jest watch
npm run test:coverage        # Jest with coverage
```

> Always re-run `npm run codegen` after any change to `schema.gql`.

## 3. Diagnostics

```bash
npx expo-doctor              # Check for dependency / config issues
npx expo install --check     # Verify installed native deps match the SDK
npx expo install --fix       # Bump native deps to SDK-compatible versions
npx expo config --type public  # Print the resolved app config (owner, projectId, plugins)
npx expo prebuild --clean    # Regenerate native ios/ + android/ dirs from config
```

## 4. EAS Auth & Setup

```bash
npm i -g eas-cli             # Install / update the EAS CLI globally
eas login                    # Log in to the perspient EAS account
eas whoami                   # Confirm the logged-in account
eas build:list               # Recent builds
eas build:configure          # (Re)generate eas.json if needed
```

---

## 5. EAS Build

Profiles come from [eas.json](eas.json): `development`, `development-simulator`, `preview`, `production`.

### Development (custom dev client, internal distribution)

```bash
# Device builds (Android = APK, iOS = device .ipa for dev client)
eas build --profile development --platform android
eas build --profile development --platform ios
eas build --profile development --platform all

# iOS Simulator build (runs in the simulator, no device provisioning)
eas build --profile development-simulator --platform ios
```

### Preview (internal distribution, `preview` channel)

```bash
eas build --profile preview --platform android
eas build --profile preview --platform ios
eas build --profile preview --platform all
```

### Production (store builds, auto-increments build number, `production` channel)

```bash
eas build --profile production --platform android
eas build --profile production --platform ios
eas build --profile production --platform all
```

Handy build flags:

```bash
--local                      # Build on your machine instead of EAS servers
--no-wait                    # Kick off the build and return immediately
--clear-cache                # Clear the remote build cache
--message "note"             # Attach a note to the build
```

## 6. Install a Build on Devices

- **Internal distribution** (development / preview): after the build finishes, EAS prints a QR code / install URL. Open it on the device to install, or:

```bash
eas build:list                        # Find the build
eas build:view <BUILD_ID>             # Get the install URL / details
```

- **Android APK**: download the `.apk` from the build page and install directly, or:

```bash
adb install path/to/app.apk           # Sideload onto a connected Android device/emulator
```

- **iOS Simulator build**: download the `.tar.gz`, unzip, then drag the `.app` onto the simulator or:

```bash
xcrun simctl install booted path/to/Mera.app
```

## 7. EAS Submit (to the stores)

`eas.json` defines the `production` submit profile (Android → Play Console **internal** track, using the Google service account key stored in EAS credentials).

```bash
# Submit the latest production build
eas submit --profile production --platform android
eas submit --profile production --platform ios
eas submit --profile production --platform all

# Submit a specific build
eas submit --platform ios --id <BUILD_ID>

# Build + submit in one step
eas build --profile production --platform ios --auto-submit
```

> iOS: first submit will prompt for Apple credentials / App Store Connect app selection. ⚠️ While the Apple org migration is in progress, always pick the **personal** team: see §10.
> Android: uploads to the `internal` track; promote to production from the Play Console.

## 8. OTA Updates (`eas update`)

OTA works for **JS/TS, styling, and GraphQL** changes only. A **new native build is required** for: native deps, SDK bumps, `app.json` native config, new native modules, or a `version` change (runtime version is `appVersion`).

**What a reader sees.** Nothing while it arrives: `OTASilentUpdater` downloads the new bundle in the
background and applies it by itself on a later return from background (only when the reader's place can
be rebuilt, once per update id, through `lib/app-restart.ts` holds and blocked routes), else on the next
cold start. No toast, no button. The first launch of the new bundle writes one quiet "Mera updated" inbox
row (Feed > Notifications) whose tap lists the `--message` of every update applied since the one that
phone last ran, so write the message for readers. A feature release also shows the What's new card once
(`WhatsNewHost`; the list is `FEATURES` in `NotificationSheetHost`, bump `WHATS_NEW_RELEASE` in
`lib/ota-notice.ts` to show a new one). The only toast left says a restored story or publication is gone.
Nothing about updates is sent anywhere.

**There is exactly one way to block a user on an update, and it is not OTA.** Raise
`APP_VERSION_IOS_MIN_SUPPORTED` / `APP_VERSION_ANDROID_MIN_SUPPORTED` in `mera-infra/cloud-run.tf` and
`terraform apply`. That drives `NativeUpdateGate` -> `ForceUpdateScreen`, a full-screen non-dismissible
"Update required" with a store link. It gates on the **store version** (`app.json` `version`), so it is
only useful once a build carrying the fix is actually live in the App Store / Play Store — raising the
floor above every shipped build locks every user out with nowhere to go.

Channels map to profiles: `development`, `preview`, `production`.

```bash
# Publish an update to a channel's branch
eas update --channel production  --message "Fix feed scoring edge case"
eas update --channel preview     --message "QA: onboarding copy tweak"
eas update --channel development  --message "WIP"

# Auto-fill the message from the latest git commit (refused by npm run update:*)
eas update --channel production --auto

# Inspect / manage updates
eas update:list --branch production
eas update:view <UPDATE_GROUP_ID>
eas channel:list
eas branch:list
```

> Because runtime version = `appVersion` (`1.2.0`), an OTA update is only delivered to installs whose native build has the **same** app version. After bumping `version` in `app.json`, ship a new native build before OTA updates reach it.

**Always publish with `npm run update:*`, never a bare `eas update`.** `scripts/ota-publish.js` exports under the EAS environment of the same name (`eas env:exec <env> 'EXPO_NO_DOTENV=1 npx expo export ...'`, iOS + Android, source maps), refuses the bundle if any file holds a test-account token (the `mera_tsk_` prefix or any local `EXPO_PUBLIC_TEST_ACCOUNT_TOKEN` value, from the shell or a `.env*` file), then runs `eas update --skip-bundler --input-dir dist --environment <env>` and uploads the source maps to Sentry (`eas update` uploads none itself, and an unsymbolicated OTA mis-groups in Sentry). Each `update:*` script already passes `--environment` (development, preview, production); the script refuses a run with none or with two different ones. The export must run under `env:exec`: with `--skip-bundler`, `eas update --environment` only labels the update and never reaches the bundle, so a plain export would ship the local `.env` and none of the EAS-hosted keys. Extra `eas update` flags go after `--`.

**`--message` is required and readers see it** in the app's "What's new" card, so write it as user copy (short, no dashes); the script refuses a missing message, `--auto` and a message with an em or en dash. Before the export it reads the last 10 updates on the channel's branch and the `app.json` runtime (`eas update:list --json`, then `eas update:view <group> --json` per group, about 10 calls, since the list cuts the message and leaves out its date) and puts them in the bundle as `EXPO_PUBLIC_OTA_NOTES`, dropping any published before `NOTES_SINCE` in the script (older messages were internal text) or holding a dash; the export runs with `--clear` because Metro's cache key ignores env values.

Write the message as short lines, one change per line (`--message $'Faster feed\nCalmer start'`), then run `node scripts/ota-notes-translate.js "<the same message>"` and commit `components/custom/notifications/ota-notes.json`. The publish refuses a message that lacks any app language, or is over 1024 characters.

```bash
npm run update:production -- --message "Faster feed loading"   # same for development, preview
node scripts/ota-publish.js --scan dist        # the leak gate alone
```

Requires `SENTRY_ORG`, `SENTRY_PROJECT`, and `SENTRY_AUTH_TOKEN` to be set (see README's Backend Requirements table).

## 9. Version Bump Checklist (new store release)

1. Bump `version` in [app.json](app.json) (e.g. `1.2.0` → `1.3.0`).
2. `eas build --profile production --platform all` (build number auto-increments).
3. `eas submit --profile production --platform all` (or use `--auto-submit` in step 2).
4. After release, OTA patches for that version: `eas update --channel production --message "..."`.

## 10. Apple team: migrated to the organization (completed 2026-08)

`com.mera.news` now lives under the **organization** team. The transfer is done and the two-team
ambiguity that used to break interactive EAS login is gone — the Apple ID no longer has a
half-enrolled team to land on, so the old `--non-interactive` workaround is no longer needed for
that reason (it is still useful in CI).

```bash
eas build  --profile production --platform ios
eas submit --profile production --platform ios   # Apple login + 2FA; select the ORG team
```

Done as part of the migration, recorded so nobody redoes or re-checks them:

1. **RevenueCat was updated first**, which is the step that matters most: the org team issues a new
   In-App Purchase key / app-specific shared secret, and receipt validation for renewals breaks
   without it. Confirmed done.
2. App transferred in App Store Connect. `ascAppId` survives a transfer, so nothing referencing it
   needed changing.
3. There is **no `submit.production.ios` block in `eas.json`** — only `android.track`. So there is no
   `appleTeamId` to update, and adding one is optional rather than outstanding.

Two things still worth doing, neither urgent:

- **Verify the iOS credentials actually belong to the org team**, with `eas credentials -p ios`. The
  previously recorded expiry of **2026-10-16** was for the *personal* team's distribution cert; after
  rotation that date no longer describes what signs your builds. Check the real one before planning a
  release near it.
- **Optional:** an App Store Connect API key under the org, added to EAS, makes iOS submits fully
  non-interactive.
