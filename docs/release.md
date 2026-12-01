# Release Guide

UniverKit uses a two-stage **Insider -> Public Promote** release pipeline with immutable Git tags created only after public npm promotion succeeds.

## Release Units

| Target (`target`)        | Packages                                                                                                   | Immutable Release Tag               |
| :----------------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| `html-binding`           | `@univerkit/binding-engine`, `@univerkit/html-view`, `@univerkit/html-view-renderer` (fixed version group) | `html-binding-v<version>`           |
| `unit-comparison-viewer` | `@univerkit/unit-comparison-viewer`                                                                        | `unit-comparison-viewer-v<version>` |

## Release Channels (`Release to Insider NPM`)

| `channel`   | Allowed Branch        | `version` Semantics                                                 | Promotable to Public npm |
| :---------- | :-------------------- | :------------------------------------------------------------------ | :----------------------- |
| `candidate` | `main` or `release/*` | **Assert**: must match `package.json` (`X.Y.Z`, `-rc.N`, `-beta.N`) | **Yes**                  |
| `insiders`  | `main` only           | **Override**: `X.Y.Z-insiders.<suffix>`                             | **No**                   |
| `dev`       | Feature branch only   | **Override**: `X.Y.Z-dev.<suffix>`                                  | **No**                   |

## Publishing & Promoting a Candidate Release

1. **Bump versions in code**: Manually dispatch `.github/workflows/bump-version.yml` (`Bump Release Version`) from `main` — fill in the version for `html_binding_version` and/or `unit_comparison_viewer_version` (leave empty to skip) and let the automated PR merge to `main`.
2. **Publish candidate to Insider NPM**:
   - Manually dispatch `.github/workflows/release.yml` (`Release to Insider NPM`) with `target`, `channel: candidate`, and exact `version`.
   - The workflow builds, tests, packs, publishes to `https://insider-npm-registry.univer.work/`, and uploads `insider-release-v1-<attempt>` (`insider-receipt.json`). **No Git tag is created at this stage.**
3. **Verify from Insider NPM**:
   - Install and smoke-test the candidate packages from Insider NPM.
   - If a defect is found: ask an organization maintainer to unpublish the version slot from Insider NPM -> fix the code keeping the same version (on `main`, or on an on-demand `release/<version>` branch if `main` has unrelated commits) -> re-run Step 2.
4. **Promote to Public npm**:
   - Dispatch `.github/workflows/promote-public.yml` (`Promote Public NPM`) from `main` and fill in `html_binding_version` and/or `unit_comparison_viewer_version` (leave empty to skip; selected units promote in parallel).
   - Each job resolves the latest valid Insider receipt, verifies exact tarball SHA-512 digests, publishes to `https://registry.npmjs.org/` via GitHub-hosted runner + npm OIDC Trusted Publisher (with Provenance), and creates the immutable tag `<target>-v<version>` at the exact verified commit.
