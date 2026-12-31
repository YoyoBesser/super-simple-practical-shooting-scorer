# CI

`dagger check` at the repo root is the gate, locally and in `.github/workflows/ci.yml`. Code: `.dagger/modules/ci/src/index.ts`. Shared checks (layout, doc links, Git LFS, actionlint) come from the `conventions` module in `dagger.toml`: [yoyo-repo-conventions docs](https://github.com/YoyoBesser/yoyo-repo-conventions/blob/main/docs/dagger-module.md).

## Contents

- [Checks](#checks)
- [Web build](#web-build)

## Checks

| Check | What |
|---|---|
| `Ci.webBuild` | `npm ci` + `expo export --platform web` |
| `Conventions.*` | Shared checks |

No unit tests or lint yet. `store/types.ts` scoring is the first thing to test.

## Web build

Same command as `.github/workflows/release.yml`, on the same Node major (20). The build env vars (`EXPO_PUBLIC_*`, `EXPO_BASE_URL`) are left unset: the check proves it builds, the release sets them. `release.yml` still builds and deploys on its own; moving it to `dagger call ci web` is a follow-up.
