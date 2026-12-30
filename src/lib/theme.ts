import { useEffect, useSyncExternalStore } from 'react'

export type ThemeMode = 'dark' | 'light' | 'system'
export type ThemeColor = 'default' | 'yellow'

const MODE_KEY = 'app-theme'
const COLOR_KEY = 'app-theme-color'
/** The bar around the page on Android. The same values are in index.html, which paints before this file is loaded. */
const BAR = { dark: '#100f15', light: '#f6f5fa' }

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* Storage is blocked; the choice lasts until the page closes. */ } }

const toMode = (value: string | null): ThemeMode | undefined => value === 'dark' || value === 'light' || value === 'system' ? value : undefined

interface Theme { mode?: ThemeMode; color: ThemeColor; systemDark: boolean }
const system = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : undefined
let theme: Theme = { mode: toMode(read(MODE_KEY)), color: read(COLOR_KEY) === 'yellow' ? 'yellow' : 'default', systemDark: system?.matches ?? true }

const listeners = new Set<() => void>()
const change = (values: Partial<Theme>) => { theme = { ...theme, ...values }; listeners.forEach(notify => notify()) }
system?.addEventListener('change', event => change({ systemDark: event.matches }))

const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify) } }

/** Until someone chooses, the app is dark and shared pages are light. Nothing is stored before that choice, so opening a shared link does not change the app. */
export function useTheme(fallback: ThemeMode = 'dark') {
  const current = useSyncExternalStore(subscribe, () => theme)
  const mode = current.mode ?? fallback
  const isDark = mode === 'system' ? current.systemDark : mode === 'dark'

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', isDark)
    root.classList.toggle('light', !isDark)
    root.classList.toggle('theme-yellow', current.color === 'yellow')
    const bar = isDark ? BAR.dark : BAR.light
    root.style.backgroundColor = bar
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar)
  }, [isDark, current.color])

  return {
    mode, isDark, color: current.color,
    setMode: (next: ThemeMode) => { write(MODE_KEY, next); change({ mode: next }) },
    setColor: (next: ThemeColor) => { write(COLOR_KEY, next); change({ color: next }) },
  }
}
