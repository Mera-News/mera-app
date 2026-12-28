# Contributing to Mera

Thank you for your interest in contributing to Mera.

## Open Source, No Outside Pull Requests

This project is open source under the GNU Affero General Public License v3.0 (AGPL-3.0-only). See
[LICENSE](LICENSE) and the [additional permissions](LICENSE-EXCEPTIONS.md). You may fork it under
that licence, under your own name (see [TRADEMARK.md](TRADEMARK.md)).

**The app takes no outside pull requests.** To report a bug or ask for a feature,
[open an issue](https://github.com/Mera-News/mera-app/issues). Contributions are accepted only from
people authorized in writing by Mera Labs B.V. (KVK 42077437), and every contribution is assigned to
Mera Labs B.V. (see "License of Contributions" below). The rest of this file is for those authorized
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
- **License review**: run `npx license-checker --summary` and confirm every new dependency permits commercial, proprietary redistribution. GPL and AGPL dependencies are not allowed: Mera Labs also sells commercial licences (see [COMMERCIAL.md](COMMERCIAL.md)), so the dependencies must stay permissive.

## Development Setup

See the [README Quick Start](README.md#quick-start) for setup instructions. This app requires backend services. The inference gateway (`mera-inference-gateway`) is published and can be self-hosted; the auth and GraphQL server is private, so you must either point at a Mera Labs deployment or implement the contracts documented in the README.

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
- **NativeWind + Gluestack UI v4**: all UI components use these libraries. Refer to the [Gluestack UI v4 docs](https://v4.gluestack.io/ui/docs/components/) before making UI changes.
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

## License of Contributions

> **Read this before you send anything.** A contribution is assigned to Mera Labs B.V. Mera Labs can then publish it under the AGPL and also sell it under a commercial licence.

By submitting any contribution to this repository (the "Software") or to Mera Labs B.V. ("Mera Labs"), whether by pull request, patch, commit, issue attachment, or any other means (a "Contribution"), you agree that:

1. **Assignment.** You irrevocably assign to Mera Labs all right, title, and interest worldwide, including all intellectual property rights, in and to your Contribution, to the maximum extent permitted by applicable law.
2. **Fallback license.** To the extent any rights cannot be assigned by law, you grant Mera Labs a perpetual, worldwide, irrevocable, exclusive, royalty-free, fully sublicensable and transferable license to use, reproduce, modify, adapt, publish, distribute, sublicense, sell, and create derivative works from your Contribution, in any form and for any purpose, including commercial use.
3. **Moral rights.** To the extent permitted by law, you waive, and agree not to assert, any moral rights in your Contribution against Mera Labs or its successors, licensees, and customers.
4. **Representations.** You represent that each Contribution is your original work or that you have all rights necessary to submit it, that you are entitled to grant the rights above, and that it infringes no third party rights. If your employer has rights to work you create, you represent that you have permission to submit the Contribution or that your employer has waived those rights.
5. **No obligation, no compensation.** Mera Labs is under no obligation to use any Contribution, and Contributions are made without expectation of payment.
6. **Outbound terms.** Once incorporated, your Contribution becomes part of the Software and is licensed on the terms Mera Labs offers for the Software: the AGPL-3.0-only in [LICENSE](LICENSE), or a commercial licence.

A contribution gives you no rights to the Mera trademarks.

The admin may ask you to sign a Contributor License Agreement (CLA) form confirming the above before your PR can be merged.

**If you do not agree to these terms, do not send a contribution.** Instead, [open an issue](https://github.com/Mera-News/mera-app/issues) describing your request or idea, and our team will take it from there.

## Contact

- **Security vulnerabilities**: see [SECURITY.md](SECURITY.md) and email security@mera.news. Do not open public issues for vulnerabilities.
- **Licensing questions**: contact@mera.news
