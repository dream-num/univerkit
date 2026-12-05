# Release Guide

UniverKit uses a two-stage **Insider -> Public Promote** release pipeline powered by `dream-num/release-actions@v1`, with immutable Git tags created only after public npm promotion succeeds.

## Release Units (`.github/release-units.json`)

Release units are declared in `.github/release-units.json`. PR CI (`CI/quality`) fails closed if any new non-`private` package under `packages/` is missing from `.github/release-units.json`.

| Unit ID (`release-units.json`) | Packages                                                                                                   | Immutable Release Tag               |
| :----------------------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| `html_binding`                 | `@univerkit/binding-engine`, `@univerkit/html-view`, `@univerkit/html-view-renderer` (fixed version group) | `html-binding-v<version>`           |
| `unit_comparison_viewer`       | `@univerkit/unit-comparison-viewer`                                                                        | `unit-comparison-viewer-v<version>` |

## Release Channels (`Release to Insider NPM`)

| `channel`   | Allowed Branch        | Version Semantics                                                                               | Promotable to Public npm |
| :---------- | :-------------------- | :---------------------------------------------------------------------------------------------- | :----------------------- |
| `candidate` | `main` or `release/*` | Uses exact `package.json` version (`X.Y.Z`, `-rc.N`, `-beta.N`, `-alpha.N`); overrides rejected | **Yes**                  |
| `insiders`  | `main` only           | Auto-derives `<X.Y.Z>-insiders.<YYYYMMDD>-<7sha>`, or uses optional `*_override`                | **No**                   |
| `dev`       | Feature branch only   | Auto-derives `<X.Y.Z>-dev.<YYYYMMDD>-<7sha>`, or uses optional `*_override`                     | **No**                   |

## Publishing & Promoting a Candidate Release

1. **Bump versions in code**:
   - Manually dispatch `.github/workflows/bump-version.yml` (`Bump Release Version`) from `main`.
   - Select `patch` / `minor` / `major` (stable versions only) or `custom` + exact SemVer (e.g. `1.0.0-rc.2` or `1.0.0`) for each unit to bump; leave others as `unchanged`.
   - Wait for the automated version bump PR to merge into `main`.
2. **Publish candidate to Insider NPM**:
   - Manually dispatch `.github/workflows/release.yml` (`Release to Insider NPM`) with `channel: candidate`, check the release units to publish, and leave `*_override` inputs empty.
   - The workflow builds, tests, packs (`pnpm pack`), publishes to Insider NPM (`npm publish`), and uploads `insider-release-v1-<attempt>` (`insider-receipt.json`). **No Git tag is created at this stage.**
3. **Verify from Insider NPM**:
   - Install and smoke-test the candidate packages from Insider NPM.
   - If a defect is found: ask an organization maintainer to unpublish the version slot from Insider NPM -> fix the code keeping the same version (on `main`, or on an on-demand `release/<version>` branch if `main` has unrelated commits) -> re-run Step 2.
4. **Promote to Public npm**:
   - Dispatch `.github/workflows/promote-public.yml` (`Promote Public NPM`) from `main` and fill in `html_binding_version` and/or `unit_comparison_viewer_version` (leave empty to skip; selected units promote in parallel).
   - Each job resolves the latest valid Insider receipt, verifies exact tarball SHA-512 digests, publishes to `https://registry.npmjs.org/` via GitHub-hosted runner + npm OIDC Trusted Publisher (with Provenance), and creates the immutable tag `<unit>-v<version>` at the exact verified commit via `tag-release@v1`.
