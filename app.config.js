// Dynamic config — extends app.json and allows env-var overrides at build time.
// EXPO_BASE_URL: set to /repo-name/ for GitHub Pages builds (default: empty = root).
// Expo reads baseUrl from experiments.baseUrl (NOT web.baseUrl).
// EXPO_PUBLIC_GOOGLE_CLIENT_ID: OAuth 2.0 web client ID for Google Drive sync.
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    baseUrl: process.env.EXPO_BASE_URL?.replace(/\/+$/, '') ?? '',
  },
})
