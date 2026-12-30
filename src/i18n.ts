// UI strings only. Names, titles, user text and the contents of archives stay untouched.
// The Russian source is the key, so a failed language download never hides a control.
export const languages = {
  ru: 'Русский',
  en: 'English',
  es: 'Español',
  'pt-BR': 'Português (Brasil)',
  de: 'Deutsch',
  fr: 'Français',
  ja: '日本語',
  'zh-CN': '简体中文',
} as const
export type Language = keyof typeof languages
export type Preference = Language | 'auto'
export type Message = keyof typeof import('./locales/en.json')
type Dictionary = Record<Message, string>

// Node imports JSON directly. Vite serves each dictionary as a JavaScript module.
const jsonOptions = typeof window === 'undefined' ? { with: { type: 'json' } } : undefined
const packs = {
  en: () => import('./locales/en.json', jsonOptions),
  de: () => import('./locales/de.json', jsonOptions),
  es: () => import('./locales/es.json', jsonOptions),
  'pt-BR': () => import('./locales/pt-BR.json', jsonOptions),
  fr: () => import('./locales/fr.json', jsonOptions),
  ja: () => import('./locales/ja.json', jsonOptions),
  'zh-CN': () => import('./locales/zh-CN.json', jsonOptions),
}
const key = 'polka.language'
const listeners = new Set<() => void>()
export const watchLanguage = (notify: () => void) => {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
let current: Language = 'ru'
let selected: Preference = 'auto'
let messages: Dictionary | undefined
let generation = 0
export const language = () => current
export const preference = () => selected
export const languageState = () => selected + '-' + current

export function preferredLanguage(locales: readonly string[]): Language {
  for (const name of locales) {
    const base = name.toLowerCase().split(/[-_]/, 1)[0]
    if (base === 'zh') return 'zh-CN'
    if (base === 'pt') return 'pt-BR'
    if (Object.hasOwn(languages, base)) return base as Language
  }
  return 'en'
}
export function tr(key: Message, values?: Record<string, string | number>): string {
  const pattern = messages?.[key] ?? key
  if (!values) return pattern
  return pattern.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token
  )
}
export function translatedError(source: string) {
  return messages && Object.hasOwn(messages, source) ? messages[source as Message] : source
}
function systemLanguages() {
  return typeof navigator === 'undefined'
    ? ['ru']
    : navigator.languages?.length
      ? navigator.languages
      : [navigator.language]
}

export async function chooseLanguage(value: Preference, persist = true) {
  const token = ++generation
  const next = value === 'auto' ? preferredLanguage(systemLanguages()) : value
  if (!Object.hasOwn(languages, next)) throw Error('Unknown language')
  const bundle = next === 'ru' ? undefined : (await packs[next]()).default
  if (token !== generation) return
  if (persist && typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  messages = bundle
  current = next
  selected = value
  if (typeof document !== 'undefined') document.documentElement.lang = next
  listeners.forEach((notify) => notify())
}

// Preserve the language of existing pre-localization installations and sync the
// choice with quick capture and other windows without reloading open editors.
export async function startLanguage() {
  const read = (): Preference => {
    const value = localStorage.getItem(key)
    if (value === 'auto' || (value && Object.hasOwn(languages, value))) return value as Preference
    return !value && (localStorage.getItem('polka.place') || localStorage.getItem('polka.key.1'))
      ? 'ru'
      : 'auto'
  }
  const reload = () => void chooseLanguage(read(), false).catch(() => {})
  window.addEventListener('storage', (e) => {
    if (e.key === key) reload()
  })
  window.addEventListener('languagechange', () => {
    if (selected === 'auto') reload()
  })
  await chooseLanguage(read())
}
