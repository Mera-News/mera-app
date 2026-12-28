# Contributing to Mera

Thank you for your interest in contributing to Mera.

## Open Source, No Outside Pull Requests

This project is open source under the GNU Affero General Public License v3.0 (AGPL-3.0-only). See
[LICENSE](LICENSE) and the [additional permissions](LICENSE-EXCEPTIONS.md). You may fork it under
that licence. A published fork or modified build needs its own name (see [TRADEMARK.md](TRADEMARK.md)).

**The app takes no outside pull requests.** To report a bug or ask for a feature,
[open an issue](https://github.com/Mera-News/mera-app/issues). Contributions are accepted only from
people authorized in writing by Mera Labs B.V. (KVK 42077437), under the
[contribution terms](#contribution-terms) below. The rest of this file is for those authorized
contributors.

`"private": true` in `package.json` is intentional: it prevents accidental `npm publish`.

## What We Accept

- Bug fixes that are reproducible and include clear reproduction steps
- Performance improvements with measurable impact
- Localization corrections to existing locale files (`lib/locales/`)
- Accessibility improvements
- Documentation fixes

For larger feature PRs, **open an issue for discussion before building**. This avoids wasted effort if the feature does not fit the project roadmap or would require changes to the auth/GraphQL backend, which is private, or the inference gateway (`mera-inference-gateway`), which is public. See [What is public and what is private](README.md#what-is-public-and-what-is-private).

## What We Do Not Accept

- PRs that remove, modify, or bypass `LICENSE`, `LICENSE-EXCEPTIONS.md`, `TRADEMARK.md`, or the `"license"` field in `package.json`
- PRs that re-introduce hardcoded `mera.news` URLs, `com.mera.news` bundle IDs, or `contact@mera.news` addresses (these must use `lib/config/branding.ts` and `.env.example` instead)
- PRs that introduce new Mera trademarks into copy or assets in a way that would require trademark permission from Mera Labs B.V. (see [TRADEMARK.md](TRADEMARK.md))
- New server-side features that require backend changes without a paired description of the required backend API contract
- Dependency additions that skip the rules in [Dependencies](#dependencies) below

## Dependencies

- **Do not add any new dependency without discussion first.** This is a hard rule: open an issue before adding a package.
- **Never add packages that request sensitive device permissions**: camera, photo library, location, contacts, microphone, etc. Mera does not use them, and adding one changes our privacy posture and store-review footprint. If a feature seems to need one, raise it for discussion before writing any code.
- **License review**: run `npx license-checker --summary` and confirm every new dependency permits commercial, proprietary redistribution. GPL and AGPL dependencies are not allowed, except Mera Labs' own packages (`mera-news-client` and `mera-news-browser`): Mera Labs also sells commercial licences (see [COMMERCIAL.md](COMMERCIAL.md)), so all other dependencies must stay permissive.

## Development Setup

See [docs/build.md](docs/build.md) for setup instructions. This app requires backend services. The inference gateway (`mera-inference-gateway`) is published and can be self-hosted; the auth and GraphQL server is private, so you must either point at a Mera Labs deployment or implement the contracts described in [docs/build.md](docs/build.md).

Day-to-day commands (npm scripts, Expo, EAS build/submit, OTA) live in [COMMANDS.md](COMMANDS.md).

**Testing**: use development builds. Build the `development` profile (`eas build --profile development`) and run against the custom dev client, not Expo Go, which cannot load the native modules this app depends on.

## Versioning & Releases

- **Always update the version in `app.json` and `package.json` together.** They must never drift apart. The runtime version policy is `appVersion`, so the `app.json` `version` is what native builds and OTA-update compatibility are keyed on: a mismatch silently breaks update targeting.
- **Follow [semantic versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`)**:
  - `PATCH` (`1.2.0` → `1.2.1`): bug fixes, no behavior change.
  - `MINOR` (`1.2.0` → `1.3.0`): new features, backward compatible.
  - `MAJOR` (`1.2.0` → `2.0.0`): breaking changes.
- **Only bump the version when publishing a new build to the App Store / Play Store.** A store release is the only thing that increments the version.
- **Never bump the version for an OTA update.** OTA updates (`eas update`) ship to installs that already share the current `appVersion`: changing the version would cut those updates off from the very builds they target. Ship OTA patches against the existing version; leave `app.json`/`package.json` untouched.

See the version-bump checklist in [COMMANDS.md](COMMANDS.md) for the full release flow.

## Code Style

- **ESLint**: run `npm run lint` before committing. The CI pipeline enforces this.
- **TypeScript**: strict mode. Do not add `// @ts-ignore` or `any` types without a comment explaining why.
- **NativeWind + Gluestack UI v4**: all UI components use these libraries. Refer to the [Gluestack UI v4 docs](https://gluestack.io/ui/docs/components/all-components) before making UI changes.
- **Routing vs rendering**: `/app` files contain routing only (no JSX rendering, no state). All rendering lives in `/components/custom/{feature}/`. See `CLAUDE.md` for details.
- **State management**: Zustand for shared/global/persisted state. React `useState`/`useRef` for local/ephemeral state.

## Pull Request Checklist

Before submitting a PR, confirm:

- [ ] `npm run lint` passes with no new warnings
- [ ] `npm test` passes
- [ ] New screens follow the `/app` (routing) / `/components/custom/` (rendering) separation
- [ ] No hardcoded `mera.news` URLs or `contact@mera.news` addresses (use `lib/config/branding.ts`)
- [ ] No Mera trademarks introduced in new copy (see [TRADEMARK.md](TRADEMARK.md))
- [ ] If a GraphQL query or mutation was added or changed: `npm run codegen` was re-run and `lib/generated/graphql-types.ts` is updated
- [ ] If the WatermelonDB schema was changed: a new migration was added to `lib/database/migrations.ts`

## Contribution terms

By opening a pull request you confirm that:

1. You wrote the contribution yourself, or you have the right to submit it.
2. If your employer has rights in what you write, you have its permission to contribute.
3. You keep the copyright in your contribution.
4. You grant Mera Labs B.V. a perpetual, worldwide, non-exclusive, royalty-free, irrevocable
   licence to use, copy, modify, publish, distribute and sublicense your contribution, including
   under any patent claims of yours that it would otherwise infringe. Mera Labs B.V. may do so as
   part of this project or of any other Mera Labs product, under this repository's licence or under
   any other licence terms, commercial ones included.

Tick the box in the pull request to say you agree. A pull request without it is not merged.

## Contact

- **Security vulnerabilities**: see [SECURITY.md](SECURITY.md) and email contact@mera.news. Do not open public issues for vulnerabilities.
- **Licensing questions**: contact@mera.news
