import { native } from './api'

type Theme = 'system' | 'light' | 'dark'
const key = 'polka.theme'
const system = matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
let preference: Theme = 'system'
let dark = false

export const themePreference = () => preference
export const isDark = () => dark
export function watchTheme(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

function apply(value: Theme) {
  const resolved = value === 'system' ? system.matches : value === 'dark'
  const changed = value !== preference
  preference = value
  dark = resolved
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content = dark ? 'dark' : 'light'
  if (native && changed) {
    // Changing the native frame can trigger a system media query too.
    // Forward the preference once, never the derived light/dark value.
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(value === 'system' ? null : value))
      .catch(() => {})
  }
  listeners.forEach((notify) => notify())
}

export function chooseTheme(value: Theme) {
  localStorage.setItem(key, value)
  apply(value)
}

export function startTheme() {
  const sync = () => {
    const saved = localStorage.getItem(key)
    apply(saved === 'light' || saved === 'dark' ? saved : 'system')
  }
  sync()
  system.addEventListener('change', () => {
    if (preference === 'system') apply('system')
  })
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) sync()
  })
}
