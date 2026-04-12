/**
 * Google Drive REST API helpers.
 * All data is stored in the app's private appDataFolder — not visible to users
 * in their Drive UI, only accessible by this app.
 *
 * Single file strategy: one `scorer-data.json` per user, containing all stages.
 */

import type { Stage } from '../store/types'

const FILE_NAME = 'scorer-data.json'
const APPDATA_SPACE = 'appDataFolder'

type DriveFileList = {
  files: Array<{ id: string; name: string; modifiedTime: string }>
}

type CloudData = {
  stages: Stage[]
  savedAt: number
}

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

/** Find the scorer data file in appDataFolder. Returns file ID or null. */
export async function findScorerFile(token: string): Promise<string | null> {
  const url = `https://www.googleapis.com/drive/v3/files?spaces=${APPDATA_SPACE}&fields=files(id,name,modifiedTime)&q=name='${FILE_NAME}'`
  const res = await fetch(url, { headers: authHeaders(token) })
  if (!res.ok) throw new Error(`Drive list failed: ${res.status}`)
  const data: DriveFileList = await res.json()
  return data.files[0]?.id ?? null
}

/** Download and parse the scorer data file. Returns null if not found. */
export async function readScorerFile(token: string): Promise<CloudData | null> {
  const fileId = await findScorerFile(token)
  if (!fileId) return null

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  if (!res.ok) throw new Error(`Drive read failed: ${res.status}`)
  return res.json() as Promise<CloudData>
}

/** Write stages to Drive. Creates the file if it doesn't exist, updates otherwise. */
export async function writeScorerFile(token: string, stages: Stage[]): Promise<void> {
  const fileId = await findScorerFile(token)
  const body: CloudData = { stages, savedAt: Date.now() }
  const content = JSON.stringify(body)

  if (fileId) {
    // Update existing file
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: content,
      },
    )
    if (!res.ok) throw new Error(`Drive update failed: ${res.status}`)
  } else {
    // Create new file with metadata
    const metadata = JSON.stringify({ name: FILE_NAME, parents: [APPDATA_SPACE] })
    const boundary = 'scorer_boundary'
    const multipart = [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n`,
      `--${boundary}--`,
    ].join('')

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipart,
      },
    )
    if (!res.ok) throw new Error(`Drive create failed: ${res.status}`)
  }
}
