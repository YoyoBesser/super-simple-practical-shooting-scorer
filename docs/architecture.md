# Architecture

## Contents

- [State](#state)
- [Screens](#screens)
- [Platform split](#platform-split)
- [Configuration](#configuration)
- [CI/CD](#cicd)

## State

Zustand v5 store with AsyncStorage persistence (`'scorer-storage'` key). Single `useStore()` hook exposes all data and actions. All scoring logic lives in `store/types.ts`:

- `computeHitFactor(hits, time)`: core scoring formula, `(A×5 + C×3 + D×1 - Miss×10) / time`.
- `computePoints(hits)`: raw points without time division.
- `getShotsForTarget(stage, targetIndex)`: handles per-target shot count overrides.
- `totalExpectedShots(stage)`: sum across all targets.

## Screens

Three screens via Expo Router, in `app/`:

- `index.tsx`: stage list (home).
- `stage/new.tsx`: create stage with target/shot configuration.
- `stage/[id].tsx`: score entry + live leaderboard (the main screen). Handles hit sequence input, edit/delete scores, category tabs.

## Platform split

`utils/captureRef.native.ts` re-exports from `react-native-view-shot`. `utils/captureRef.ts` is a web stub that throws. Web PNG export uses `html-to-image` directly in `app/stage/[id].tsx`.

## Configuration

- **Metro** (`metro.config.js`): `unstable_enablePackageExports: false`. Required because Zustand v5 ships ESM-only builds with `import.meta`, which break Metro's package exports resolution.
- **TypeScript**: `@/*` alias maps to the project root.
- **App config** (`app.config.js`): sets `baseUrl` from the `EXPO_BASE_URL` env var for GitHub Pages.
- **Version info**: `EXPO_PUBLIC_COMMIT_HASH` and `EXPO_PUBLIC_BUILD_TIME` are injected at build time and read in `constants/version.ts`.
- **`scripts/patch-devtools.sh`** (npm `postinstall`): stubs the React Native DevTools Electron binary, which crashes when run as root in WSL.

## CI/CD

`.github/workflows/release.yml`, on push to `main`: exports web and deploys to GitHub Pages. Repo Settings → Pages source must be "GitHub Actions".
