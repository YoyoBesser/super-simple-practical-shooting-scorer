import { useEffect, useCallback } from 'react'
import { Platform, View, Pressable, Text, StyleSheet } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'

function rand() {
  return Math.random().toString(36).slice(2, 8)
}

function CacheBuster() {
  if (Platform.OS !== 'web') return null

  const bust = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.set(rand(), rand())
    url.searchParams.set(rand(), rand())
    url.searchParams.set(rand(), rand())
    window.location.href = url.toString()
  }, [])

  return (
    <View style={bs.wrap} pointerEvents="box-none">
      <Pressable style={bs.btn} onPress={bust}>
        <Text style={bs.txt}>↺ reload</Text>
      </Pressable>
    </View>
  )
}

const bs = StyleSheet.create({
  wrap: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingBottom: 4,
    zIndex: 999,
    pointerEvents: 'box-none',
  } as any,
  btn: {
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  txt: { color: '#555', fontSize: 11 },
})

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS !== 'web') return
    // Match app background so zooming out shows dark borders, not white
    document.documentElement.style.backgroundColor = '#1a1a1a'
    document.body.style.backgroundColor = '#1a1a1a'
    // position:fixed prevents the browser auto-scrolling to a focused input,
    // which causes the layout to "jump" on mobile when the keyboard appears
    document.body.style.position = 'fixed'
    document.body.style.width = '100%'
    // Tighten viewport: prevent pinch-zoom, fill notched screens
    const vp = document.querySelector('meta[name="viewport"]')
    if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
    // Prevent pinch-zoom on iOS WebKit via gesture events
    const preventZoom = (e: Event) => e.preventDefault()
    document.addEventListener('gesturestart', preventZoom)
    // Load Google Identity Services script for cloud sync
    if (!document.getElementById('gsi-script')) {
      const script = document.createElement('script')
      script.id = 'gsi-script'
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      document.head.appendChild(script)
    }
    return () => document.removeEventListener('gesturestart', preventZoom)
  }, [])

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#111' },
          headerTintColor: '#fff',
          contentStyle: { backgroundColor: '#1a1a1a' },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Stages' }} />
        <Stack.Screen name="stage/new" options={{ title: 'New Stage' }} />
        <Stack.Screen name="stage/[id]" options={{ title: 'Score Entry' }} />
      </Stack>
      <CacheBuster />
    </>
  )
}
