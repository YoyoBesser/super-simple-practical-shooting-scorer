import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Stage, ShooterScore } from './types'
import type { GoogleUser } from '../utils/googleAuth'
import { revokeToken, fetchUserInfo } from '../utils/googleAuth'
import { readScorerFile, writeScorerFile } from '../utils/googleDrive'

export type SyncStatus = 'idle' | 'syncing' | 'success' | 'error'

type State = {
  stages: Stage[]

  // Google auth / sync state (not persisted)
  googleUser: GoogleUser | null
  googleToken: string | null
  syncStatus: SyncStatus
  syncError: string | null
  lastSyncTime: number | null

  // Stage actions
  addStage: (name: string, numTargets: number, shotsPerTarget: number, shotsPerTargetList?: number[]) => string
  deleteStage: (id: string) => void
  addScore: (stageId: string, score: Omit<ShooterScore, 'id'>) => void
  deleteScore: (stageId: string, scoreId: string) => void
  updateScore: (stageId: string, scoreId: string, score: Omit<ShooterScore, 'id'>) => void

  // Auth + sync actions
  loginWithGoogle: (token: string) => Promise<void>
  logoutGoogle: () => Promise<void>
  syncToCloud: () => Promise<void>
  syncFromCloud: () => Promise<void>
}

function uuid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/**
 * Merge two lists of stages. Stages from both sources are unioned by ID.
 * Stage metadata conflict: newer stage.lastEdit wins (covers stage config changes).
 * Score conflict: each score is compared individually by score.lastEdit so that
 * a recent edit on one device is never overwritten by an older version on another.
 * Unique scores from either side are always kept.
 */
function mergeStages(local: Stage[], cloud: Stage[]): Stage[] {
  const merged = new Map<string, Stage>(local.map((s) => [s.id, s]))
  for (const cloudStage of cloud) {
    const localStage = merged.get(cloudStage.id)
    if (!localStage) {
      merged.set(cloudStage.id, cloudStage)
    } else {
      // Stage metadata: newer stage.lastEdit wins
      const baseStage = (cloudStage.lastEdit ?? 0) > (localStage.lastEdit ?? 0) ? cloudStage : localStage
      // Scores: start with local, then for each cloud score prefer whichever was edited more recently
      const scoreMap = new Map(localStage.scores.map((sc) => [sc.id, sc]))
      for (const cloudSc of cloudStage.scores) {
        const localSc = scoreMap.get(cloudSc.id)
        if (!localSc) {
          scoreMap.set(cloudSc.id, cloudSc)
        } else if ((cloudSc.lastEdit ?? 0) > (localSc.lastEdit ?? 0)) {
          scoreMap.set(cloudSc.id, cloudSc)
        }
        // else keep local (same id, local is newer or equal)
      }
      merged.set(cloudStage.id, { ...baseStage, scores: Array.from(scoreMap.values()) })
    }
  }
  return Array.from(merged.values())
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      stages: [],

      // Auth state — not persisted (see partialize below)
      googleUser: null,
      googleToken: null,
      syncStatus: 'idle',
      syncError: null,
      lastSyncTime: null,

      // ── Stage actions ────────────────────────────────────────────────────────

      addStage: (name, numTargets, shotsPerTarget, shotsPerTargetList) => {
        const id = uuid()
        set((s) => ({
          stages: [...s.stages, { id, name, numTargets, shotsPerTarget, shotsPerTargetList, scores: [], lastEdit: Date.now() }],
        }))
        return id
      },

      deleteStage: (id) =>
        set((s) => ({ stages: s.stages.filter((st) => st.id !== id) })),

      addScore: (stageId, score) =>
        set((s) => ({
          stages: s.stages.map((st) =>
            st.id === stageId
              ? { ...st, lastEdit: Date.now(), scores: [...st.scores, { ...score, id: uuid(), lastEdit: Date.now() }] }
              : st
          ),
        })),

      deleteScore: (stageId, scoreId) =>
        set((s) => ({
          stages: s.stages.map((st) =>
            st.id === stageId
              ? { ...st, lastEdit: Date.now(), scores: st.scores.filter((sc) => sc.id !== scoreId) }
              : st
          ),
        })),

      updateScore: (stageId, scoreId, score) =>
        set((s) => ({
          stages: s.stages.map((st) =>
            st.id === stageId
              ? {
                  ...st,
                  lastEdit: Date.now(),
                  scores: st.scores.map((sc) =>
                    sc.id === scoreId ? { ...score, id: scoreId, lastEdit: Date.now() } : sc
                  ),
                }
              : st
          ),
        })),

      // ── Auth + sync actions ──────────────────────────────────────────────────

      loginWithGoogle: async (token: string) => {
        set({ syncStatus: 'syncing', syncError: null })
        try {
          const user = await fetchUserInfo(token)
          set({ googleUser: user, googleToken: token })
          // Pull from cloud and merge immediately on login
          const cloud = await readScorerFile(token)
          if (cloud) {
            const merged = mergeStages(get().stages, cloud.stages)
            set({ stages: merged, lastSyncTime: cloud.savedAt })
          }
          set({ syncStatus: 'success' })
        } catch (err) {
          set({ syncStatus: 'error', syncError: String(err) })
        }
      },

      logoutGoogle: async () => {
        const { googleToken } = get()
        if (googleToken) await revokeToken(googleToken)
        set({ googleUser: null, googleToken: null, syncStatus: 'idle', syncError: null })
      },

      syncToCloud: async () => {
        const { googleToken, stages } = get()
        if (!googleToken) return
        set({ syncStatus: 'syncing', syncError: null })
        try {
          await writeScorerFile(googleToken, stages)
          set({ syncStatus: 'success', lastSyncTime: Date.now() })
        } catch (err) {
          set({ syncStatus: 'error', syncError: String(err) })
        }
      },

      syncFromCloud: async () => {
        const { googleToken } = get()
        if (!googleToken) return
        set({ syncStatus: 'syncing', syncError: null })
        try {
          const cloud = await readScorerFile(googleToken)
          if (cloud) {
            const merged = mergeStages(get().stages, cloud.stages)
            set({ stages: merged, lastSyncTime: cloud.savedAt, syncStatus: 'success' })
          } else {
            set({ syncStatus: 'success' })
          }
        } catch (err) {
          set({ syncStatus: 'error', syncError: String(err) })
        }
      },
    }),
    {
      name: 'scorer-storage',
      storage: createJSONStorage(() => AsyncStorage),
      // Only persist stages — auth tokens should never hit persistent storage
      partialize: (state) => ({ stages: state.stages }),
    }
  )
)
