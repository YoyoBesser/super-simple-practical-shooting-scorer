/**
 * Thin wrapper around Google Identity Services (GIS) token client.
 * Only runs on web — native platforms would need expo-auth-session instead.
 *
 * GIS is loaded as a <script> tag in _layout.tsx and exposes window.google.
 * The token model (implicit grant) gives us a short-lived access token directly
 * in the browser — no backend / redirect server needed.
 */

export type GoogleUser = {
  name: string
  email: string
  picture: string
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (response: { access_token?: string; error?: string }) => void
            prompt?: string
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void }
        }
        id: {
          revoke: (token: string, done: () => void) => void
        }
      }
    }
  }
}

let tokenClient: ReturnType<
  NonNullable<Window['google']>['accounts']['oauth2']['initTokenClient']
> | null = null

const SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ')

/** Initialize (or re-initialize) the GIS token client. Call once per session. */
export function initTokenClient(
  clientId: string,
  onToken: (token: string) => void,
  onError: (err: string) => void,
) {
  if (typeof window === 'undefined' || !window.google) return
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES,
    callback: (response) => {
      if (response.access_token) {
        onToken(response.access_token)
      } else {
        onError(response.error ?? 'unknown_error')
      }
    },
  })
}

/** Trigger the Google sign-in popup. `initTokenClient` must have been called first. */
export function requestAccessToken(prompt = '') {
  tokenClient?.requestAccessToken({ prompt })
}

/** Revoke the token and clear the client. */
export function revokeToken(token: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.google) return resolve()
    // GIS revoke
    fetch(`https://oauth2.googleapis.com/revoke?token=${token}`, { method: 'POST' })
      .finally(resolve)
  })
}

/** Fetch the signed-in user's profile using the People API. */
export async function fetchUserInfo(token: string): Promise<GoogleUser> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error('Failed to fetch user info')
  const data = await res.json()
  return {
    name: data.name ?? data.email ?? 'Unknown',
    email: data.email ?? '',
    picture: data.picture ?? '',
  }
}
