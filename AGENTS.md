# AGENTS.md

Practical shooting scorer for IPSC/USPSA-style stages: define stages, enter shooter time + hits (A/C/D/Miss), see ranked leaderboards per category (Open/Standard/Production), export PNG. Expo (React Native + web), deployed to GitHub Pages.

Follows [yoyo-repo-conventions](https://github.com/YoyoBesser/yoyo-repo-conventions)
(skills `repo-layout`, `repo-tooling`, `repo-ci`, `repo-docs`). Rules below are
specific to this repo and win on conflict.

## Commands

```bash
npm start           # Expo dev server (all platforms)
npm run web         # Web dev server
npm run android     # Android dev
npm run ios         # iOS dev
npm run build:web   # Export static web build to dist/
```

No test or lint commands yet.

## Layout

- `store/`: Zustand store + all scoring logic (`store/types.ts`).
- `app/`: Expo Router screens.
- `utils/`: platform splits, Google Drive sync.
- `docs/`: [architecture.md](docs/architecture.md), [changelog/](docs/changelog/README.md).

## Rules

- **Public repo.** No secrets or private info. `EXPO_PUBLIC_GOOGLE_CLIENT_ID` comes from repo secrets at build time.
- Scoring formula changes go through `store/types.ts` only. See [docs/architecture.md#state](docs/architecture.md#state).
