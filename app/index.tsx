import { useState, useEffect, useCallback } from 'react'
import { View, Text, FlatList, Pressable, StyleSheet, Platform, Image, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { useStore } from '../store/useStore'
import type { Stage } from '../store/types'
import { COMMIT_HASH, BUILD_TIME } from '../constants/version'
import { initTokenClient, requestAccessToken } from '../utils/googleAuth'

const GOOGLE_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? ''

export default function HomeScreen() {
  const router = useRouter()
  const stages = useStore((s) => s.stages)
  const deleteStage = useStore((s) => s.deleteStage)
  const googleUser = useStore((s) => s.googleUser)
  const syncStatus = useStore((s) => s.syncStatus)
  const syncError = useStore((s) => s.syncError)
  const lastSyncTime = useStore((s) => s.lastSyncTime)
  const loginWithGoogle = useStore((s) => s.loginWithGoogle)
  const logoutGoogle = useStore((s) => s.logoutGoogle)
  const syncToCloud = useStore((s) => s.syncToCloud)
  const syncFromCloud = useStore((s) => s.syncFromCloud)

  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [showSyncMenu, setShowSyncMenu] = useState(false)

  // Initialize GIS token client once the script is loaded (web only)
  useEffect(() => {
    if (Platform.OS !== 'web' || !GOOGLE_CLIENT_ID) return

    const init = () => {
      if (typeof window !== 'undefined' && window.google) {
        initTokenClient(
          GOOGLE_CLIENT_ID,
          (token) => { loginWithGoogle(token) },
          (err) => { console.warn('Google auth error:', err) },
        )
      }
    }

    // Script may already be loaded
    if (typeof window !== 'undefined' && window.google) {
      init()
    } else {
      const script = document.getElementById('gsi-script')
      script?.addEventListener('load', init)
      return () => script?.removeEventListener('load', init)
    }
  }, [loginWithGoogle])

  const handleSignIn = useCallback(() => {
    requestAccessToken()
  }, [])

  // Auto-sync every 10–100 s while page is open and focused
  useEffect(() => {
    if (Platform.OS !== 'web' || !googleUser) return
    let timer: ReturnType<typeof setTimeout>
    function scheduleNext() {
      const delay = (10 + Math.random() * 90) * 1000
      timer = setTimeout(async () => {
        if (document.visibilityState === 'visible') {
          await syncFromCloud()
          await syncToCloud()
        }
        scheduleNext()
      }, delay)
    }
    scheduleNext()
    return () => clearTimeout(timer)
  }, [googleUser, syncFromCloud, syncToCloud])

  const handleSync = useCallback(async () => {
    setShowSyncMenu(false)
    await syncFromCloud()
    await syncToCloud()
  }, [syncFromCloud, syncToCloud])

  const handleLogout = useCallback(async () => {
    setShowSyncMenu(false)
    await logoutGoogle()
  }, [logoutGoogle])

  const handleExportJson = useCallback(() => {
    if (typeof window === 'undefined') return
    const json = JSON.stringify({ stages }, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const date = new Date().toISOString().slice(0, 10)
    a.href = url
    a.download = `scorer-backup-${date}.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [stages])

  const isSyncing = syncStatus === 'syncing'

  return (
    <View style={s.container}>
      {/* Sync bar */}
      <View style={s.syncBar}>
        {Platform.OS === 'web' && stages.length > 0 && (
          <Pressable style={s.exportBtn} onPress={handleExportJson}>
            <Text style={s.exportBtnText}>Export JSON</Text>
          </Pressable>
        )}
        {!googleUser ? (
          Platform.OS === 'web' && GOOGLE_CLIENT_ID ? (
            <Pressable style={s.signInBtn} onPress={handleSignIn}>
              <Text style={s.signInText}>Sign in with Google to sync</Text>
            </Pressable>
          ) : null
        ) : (
          <Pressable style={s.userRow} onPress={() => setShowSyncMenu((v) => !v)}>
            {googleUser.picture ? (
              <Image source={{ uri: googleUser.picture }} style={s.avatar} />
            ) : (
              <View style={s.avatarPlaceholder}>
                <Text style={s.avatarInitial}>{googleUser.name[0]}</Text>
              </View>
            )}
            <View style={s.userInfo}>
              <Text style={s.userName} numberOfLines={1}>{googleUser.name}</Text>
              {lastSyncTime ? (
                <Text style={s.syncTime}>
                  Last sync: {new Date(lastSyncTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </Text>
              ) : (
                <Text style={s.syncTime}>Not yet synced</Text>
              )}
            </View>
            {isSyncing ? (
              <ActivityIndicator color="#e63946" size="small" />
            ) : (
              <Text style={s.syncChevron}>{showSyncMenu ? '▲' : '▼'}</Text>
            )}
          </Pressable>
        )}
      </View>

      {/* Sync dropdown menu */}
      {showSyncMenu && googleUser && (
        <View style={s.syncMenu}>
          <Pressable style={s.syncMenuItem} onPress={handleSync} disabled={isSyncing}>
            <Text style={s.syncMenuText}>Sync now</Text>
          </Pressable>
          <Pressable style={s.syncMenuItem} onPress={handleLogout}>
            <Text style={[s.syncMenuText, s.syncMenuLogout]}>Sign out</Text>
          </Pressable>
        </View>
      )}

      {syncStatus === 'error' && syncError && (
        <View style={s.errorBanner}>
          <Text style={s.errorText} numberOfLines={2}>Sync error: {syncError}</Text>
        </View>
      )}

      <FlatList
        data={stages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={stages.length === 0 ? s.emptyContainer : s.list}
        ListEmptyComponent={
          <Text style={s.empty}>No stages yet.{'\n'}Tap + to create one.</Text>
        }
        renderItem={({ item }: { item: Stage }) =>
          confirmingId === item.id ? (
            <View style={s.confirmRow}>
              <Text style={s.confirmText}>Delete "{item.name}"?</Text>
              <View style={s.confirmBtns}>
                <Pressable style={s.confirmNo} onPress={() => setConfirmingId(null)}>
                  <Text style={s.confirmNoText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={s.confirmYes}
                  onPress={() => { deleteStage(item.id); setConfirmingId(null) }}
                >
                  <Text style={s.confirmYesText}>Delete</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={s.row}>
              <Pressable
                style={({ pressed }: { pressed: boolean }) => [s.rowMain, pressed && s.pressed]}
                onPress={() => router.push(`/stage/${item.id}`)}
              >
                <View>
                  <Text style={s.stageName}>{item.name}</Text>
                  <Text style={s.stageSub}>
                    {item.numTargets} target{item.numTargets !== 1 ? 's' : ''} · {item.scores.length} score{item.scores.length !== 1 ? 's' : ''}
                  </Text>
                </View>
                <Text style={s.arrow}>›</Text>
              </Pressable>
              <Pressable style={s.deleteBtn} onPress={() => setConfirmingId(item.id)}>
                <Text style={s.deleteBtnText}>✕</Text>
              </Pressable>
            </View>
          )
        }
      />
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Pressable style={s.fab} onPress={() => router.push('/stage/new')}>
          <Text style={s.fabText}>+</Text>
        </Pressable>
        <Text style={s.version}>
          {COMMIT_HASH}{BUILD_TIME ? `  ·  ${new Date(BUILD_TIME).toLocaleString('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
        </Text>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 10 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { color: '#666', fontSize: 18, textAlign: 'center', lineHeight: 30 },

  // Sync bar
  syncBar: {
    backgroundColor: '#222',
    borderBottomWidth: 1,
    borderBottomColor: '#333',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  exportBtn: {
    backgroundColor: '#2a2a2a',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#444',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  exportBtnText: { color: '#aaa', fontSize: 13 },
  signInBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#2a2a2a',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#444',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  signInText: { color: '#aaa', fontSize: 14 },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  avatarPlaceholder: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: '#444',
    justifyContent: 'center', alignItems: 'center',
  },
  avatarInitial: { color: '#fff', fontSize: 14, fontWeight: '700' },
  userInfo: { flex: 1 },
  userName: { color: '#fff', fontSize: 14, fontWeight: '600' },
  syncTime: { color: '#666', fontSize: 11, marginTop: 1 },
  syncChevron: { color: '#555', fontSize: 12 },

  // Sync dropdown
  syncMenu: {
    backgroundColor: '#2a2a2a',
    borderBottomWidth: 1,
    borderBottomColor: '#333',
    paddingVertical: 4,
  },
  syncMenuItem: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  syncMenuText: { color: '#fff', fontSize: 15 },
  syncMenuLogout: { color: '#e63946' },

  errorBanner: {
    backgroundColor: '#3a1a1a',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  errorText: { color: '#e63946', fontSize: 12 },

  row: {
    backgroundColor: '#2a2a2a',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  rowMain: {
    flex: 1,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pressed: { opacity: 0.7 },
  stageName: { color: '#fff', fontSize: 18, fontWeight: '600' },
  stageSub: { color: '#888', fontSize: 13, marginTop: 3 },
  arrow: { color: '#555', fontSize: 24 },
  deleteBtn: {
    backgroundColor: '#3a1a1a',
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteBtnText: { color: '#e63946', fontSize: 18 },

  confirmRow: {
    backgroundColor: '#2a2a2a',
    borderRadius: 10,
    padding: 14,
    gap: 10,
  },
  confirmText: { color: '#fff', fontSize: 15 },
  confirmBtns: { flexDirection: 'row', gap: 10 },
  confirmNo: {
    flex: 1,
    backgroundColor: '#3a3a3a',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmNoText: { color: '#aaa', fontSize: 15, fontWeight: '600' },
  confirmYes: {
    flex: 1,
    backgroundColor: '#e63946',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  confirmYesText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  fab: {
    position: 'absolute',
    bottom: 30,
    right: 24,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#e63946',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
  },
  fabText: { color: '#fff', fontSize: 32, lineHeight: 36 },
  version: {
    position: 'absolute',
    bottom: 8,
    left: 0,
    right: 0,
    textAlign: 'center',
    color: '#333',
    fontSize: 11,
  },
})
