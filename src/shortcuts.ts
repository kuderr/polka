import { useSyncExternalStore } from 'react'
import extension from '../extension/manifest.json' with { type: 'json' }
import { isTauri } from '@tauri-apps/api/core'
import { isEditable } from './model.ts'
import { shelfViews } from './shelf.ts'

// Store physical key codes. Switching between keyboard layouts must not move a shortcut.
export function defaults(desktop: boolean) {
  const views = { grid: 'Shift+KeyG', gallery: 'Shift+KeyI', list: 'Shift+KeyL', board: 'Shift+KeyB' }
  if (desktop) {
    for (const [index, mode] of shelfViews.entries()) views[mode] = 'Alt+Digit' + (index + 1)
  }
  return {
    add: desktop ? 'Mod+KeyN' : 'Shift+KeyN',
    search: 'Mod+KeyK',
    sidebar: 'Mod+KeyB',
    settings: 'Mod+Comma',
    ...views,
    save: 'Mod+Enter',
    selectAll: 'Mod+KeyA',
    markdown: 'Shift+KeyM',
    remove: 'Delete',
    picker: 'KeyA',
    select: 'KeyV',
    pan: 'KeyH',
    note: 'KeyN',
    text: 'KeyT',
    ink: 'KeyP',
    rect: 'KeyR',
    ellipse: 'KeyO',
    diamond: 'KeyD',
    connect: 'KeyC',
    erase: 'KeyE',
    fit: 'Shift+Digit1',
    duplicate: 'Mod+KeyD',
    undo: 'Mod+KeyZ',
    redo: 'Mod+Shift+KeyZ',
    zoomIn: 'Equal',
    zoomOut: 'Minus',
    resetZoom: 'Digit0',
    inbox: 'Shift+KeyU',
    nextItem: 'KeyJ',
    previousItem: 'KeyK',
    openItem: 'KeyI',
    shelfSelect: 'KeyX',
    shelfMove: 'KeyM',
    shelfToday: 'Shift+KeyT',
    zenCard: 'KeyZ',
    editCard: 'Shift+KeyE',
    markDone: 'KeyG',
    boardFind: 'Mod+KeyF',
    boardFocus: 'KeyF',
    boardFocusToggle: 'Shift+KeyF',
    previousNeighbor: 'BracketLeft',
    nextNeighbor: 'BracketRight',
    boardDirections: '',
    boardBack: '',
    tags: '',
    newTab: desktop ? 'Mod+KeyT' : '',
  }
}

export type Bindings = ReturnType<typeof defaults>
// Legacy profiles may already use I to navigate, edit or select in a card.
// Keep the help and the card's key handler in sync with those bindings.
export function cardInfoKey(keys: Bindings, canSelect = true) {
  return [keys.editCard, keys.previousItem, keys.nextItem, canSelect && keys.shelfSelect].includes('KeyI')
    ? undefined
    : 'I'
}

export type Shortcut = keyof Bindings
export type GlobalId = 'quick' | 'reference'
export type BindingId = Shortcut | GlobalId
export type BindingIssue = 'unsupported' | 'modifier' | 'global' | 'reserved' | 'conflict' | 'tab'
type Problem = { issue: BindingIssue; other?: BindingId }
type Press = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>
const desktop = isTauri()
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const standard = defaults(desktop)
export const actions = Object.keys(standard) as Shortcut[]
export const shortcutGroups = {
  navigation: ['add', 'newTab', 'search', 'sidebar', 'settings', 'inbox', ...shelfViews],
  shelf: ['openItem', 'shelfSelect', 'nextItem', 'previousItem', 'shelfMove', 'shelfToday'],
  card: ['zenCard', 'editCard', 'save'],
  shared: ['tags', 'markdown', 'markDone', 'selectAll', 'remove', 'undo', 'redo'],
  board: [
    'boardFind',
    'boardFocus',
    'boardFocusToggle',
    'previousNeighbor',
    'nextNeighbor',
    'boardDirections',
    'boardBack',
    'picker',
    'select',
    'pan',
    'note',
    'text',
    'ink',
    'rect',
    'ellipse',
    'diamond',
    'connect',
    'erase',
    'fit',
    'duplicate',
    'zoomIn',
    'zoomOut',
    'resetZoom',
  ],
} as const satisfies Record<string, readonly Shortcut[]>
export const shortcutStorage = 'polka.shortcuts'
export const standardQuick = 'Mod+Shift+Space'
export const standardReference = 'Alt+Shift+KeyR'

export function fromGlobal(value: string) {
  return value.replace(/^CommandOrControl\+/, 'Mod+').replace(/\+([A-Z])$/, '+Key$1')
}
export function toGlobal(value: string) {
  return value.replace(/^Mod\+/, 'CommandOrControl+').replace(/\+Key([A-Z])$/, '+$1')
}

const symbols: Record<string, string> = {
  Period: '.',
  Comma: ',',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '−',
  Equal: '=',
  Backquote: '`',
}
export function displayKeys(binding: string, apple = mac) {
  return binding
    .split('+')
    .map((part) => {
      if (part === 'Mod') return apple ? '⌘' : 'Ctrl'
      if (part === 'Alt' && apple) return '⌥'
      return symbols[part] ?? part.replace(/^(Key|Digit)/, '')
    })
    .join(' + ')
}

export function codeFor(event: Press, apple = mac) {
  const { code, ctrlKey, metaKey, altKey, shiftKey } = event
  if (metaKey && (!apple || ctrlKey)) return ''
  const primary = metaKey || ctrlKey ? (ctrlKey && apple ? 'Ctrl+' : 'Mod+') : ''
  return primary + (altKey ? 'Alt+' : '') + (shiftKey ? 'Shift+' : '') + code
}

// Platform alternatives are active only while the action uses its default key.
function aliases(keys: Bindings) {
  const alternatives: [string, Shortcut][] = []
  if (keys.redo === 'Mod+Shift+KeyZ') alternatives.push(['Mod+KeyY', 'redo'])
  if (keys.zoomIn === 'Equal') alternatives.push(['Shift+Equal', 'zoomIn'], ['NumpadAdd', 'zoomIn'])
  if (keys.zoomOut === 'Minus') alternatives.push(['NumpadSubtract', 'zoomOut'])
  if (keys.save === 'Mod+Enter') alternatives.push(['Mod+KeyS', 'save'])
  if (keys.remove === 'Delete') {
    alternatives.push(['Backspace', 'remove'])
    if (mac) alternatives.push(['Mod+Backspace', 'remove'])
  }
  return alternatives
}
function lookup(keys: Bindings) {
  const map = new Map(aliases(keys))
  for (const id of actions) if (keys[id]) map.set(keys[id], id)
  return map
}

const keyPattern =
  /^(?:(?:Mod|Ctrl)\+)?(?:Alt\+)?(?:Shift\+)?(?:Key[A-Z]|Digit\d|F(?:[1-9]|1[0-9]|2[0-4])|Enter|Space|Delete|Comma|Period|Minus|Equal|Slash|Semicolon|Quote|Backquote|BracketLeft|BracketRight|Backslash)$/
export const extensionCommands = extension.commands
const protectedKeys = new Set([
  'Mod+KeyC',
  'Mod+KeyX',
  'Mod+KeyV',
  'Mod+Shift+KeyV',
  'Mod+KeyW',
  'Mod+KeyQ',
  'Mod+KeyR',
  'Mod+Shift+KeyW',
  'Mod+Shift+KeyR',
  'Mod+Shift+KeyT',
  'Mod+Alt+Delete',
  'Mod+Shift+Delete',
  'Mod+Space',
  'Alt+Space',
  'Alt+F4',
  'Mod+F4',
  ...Object.values(extensionCommands).map((cmd) => fromGlobal(cmd.suggested_key.default)),
  'F2',
  'Shift+F10',
  'F5',
  'F11',
  'F12',
])
const numberedTab = /^Mod\+Digit([1-9])$/
const browserKeys =
  /^(?:Mod\+(?:Digit[0-9]|Key[HLNOPTU]|Minus|Equal|Shift\+Key[BCIJNPT])|Alt\+Key[DF]|F[136])$/
function reserved(key: string, native: boolean) {
  return protectedKeys.has(key) || (!native && browserKeys.test(key))
}
// The global shortcut plugin on macOS only maps physical keys through F20.
export function unsupportedMacFunctionKey(key: string) {
  return mac && /(?:^|\+)F2[1-4]$/.test(key)
}
export function bindingIssue(
  id: BindingId,
  key: string,
  keys: Bindings,
  quick: string,
  native = desktop,
  reference = ''
): Problem | undefined {
  if (!key) return
  if (!keyPattern.test(key)) return { issue: 'unsupported' }
  if (reserved(key, native)) return { issue: 'reserved' }
  const main = /^(Mod|Ctrl)\+/.test(key)
  const global = id === 'quick' || id === 'reference'
  if (global && unsupportedMacFunctionKey(key)) return { issue: 'unsupported' }
  if (global && mac && key === 'Mod+Shift+KeyQ') return { issue: 'reserved' }
  if (global && key.split('+').length < 3 && !/^F(?:1[3-9]|2[0-4])$/.test(key)) return { issue: 'global' }
  if (id === 'save' && !main) return { issue: 'modifier' }
  // Keep the editor's select/cut/copy/paste/undo and word deletion intact.
  if (id === 'save' && (/^(?:Mod|Ctrl)\+(?:Shift\+)?Key[ACVXYZ]$/.test(key) || key.endsWith('+Delete')))
    return { issue: 'reserved' }
  if (key === 'Enter' || key === 'Shift+Enter') return { issue: 'reserved' }
  if (id === 'remove' && !main && !key.startsWith('Alt+') && key !== 'Delete') return { issue: 'modifier' }
  // Resetting one binding also restores its aliases. For example, Ctrl+Y
  // could now belong to another command after Redo was remapped.
  const taken = lookup(keys)
  const candidates = [key]
  if (!global) {
    for (const [extra, owner] of aliases({ ...keys, [id]: key })) {
      if (id === owner) candidates.push(extra)
    }
  }
  for (const candidate of candidates) {
    if (id !== 'quick' && quick === candidate) return { issue: 'conflict', other: 'quick' }
    if (id !== 'reference' && reference === candidate) return { issue: 'conflict', other: 'reference' }
    const other = taken.get(candidate)
    if (other && other !== id) return { issue: 'conflict', other }
  }
  // Keep old explicit assignments valid when loading the whole map. New
  // assignments cannot silently take a position away from the tab strip.
  if (native && !global && numberedTab.test(key) && keys[id] !== key) return { issue: 'tab' }
  // Keep the card's fixed details key and system undo/redo available
  // even when the corresponding shelf and board shortcuts are remapped.
  if (id === 'zenCard' && (key === 'KeyI' || /^(?:Mod|Ctrl)\+(?:KeyY|(?:Shift\+)?KeyZ)$/.test(key)))
    return { issue: 'reserved' }
  // Space and its variants select a focused card or pan the board. Only a
  // native system shortcut can reliably receive them before the page does.
  if (!global && key.endsWith('Space')) return { issue: 'reserved' }
}

// Reject corrupt or conflicting preferences as a unit. Bindings can legitimately
// swap places, so validation must see the final map rather than an edit sequence.
export function decodeBindings(raw: string | null, native = desktop): Bindings {
  const base = defaults(native)
  if (!raw) return base
  try {
    const change = JSON.parse(raw)
    if (!change || Array.isArray(change) || typeof change !== 'object') return base
    const keys = { ...base }
    const assigned = new Set<string>()
    for (const id of actions) {
      if (!Object.hasOwn(change, id)) continue
      if (typeof change[id] !== 'string') return base
      keys[id] = reserved(change[id], native) ? '' : change[id]
      assigned.add(keys[id])
    }
    // Explicit shortcuts take priority over defaults. Validate swaps as a unit.
    for (const id of actions) {
      if (!Object.hasOwn(change, id) && assigned.has(keys[id])) keys[id] = ''
    }
    if (actions.some((id) => bindingIssue(id, keys[id], keys, '', native))) return base
    return keys
  } catch {
    return base
  }
}

function read() {
  try {
    return decodeBindings(localStorage.getItem(shortcutStorage))
  } catch {
    return standard
  }
}
let current = read()
let byCode = lookup(current)
const listeners = new Set<() => void>()
function replace(next: Bindings) {
  current = next
  byCode = lookup(next)
  for (const notify of listeners) notify()
}
function subscribe(subscriber: () => void) {
  listeners.add(subscriber)
  return () => listeners.delete(subscriber)
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === shortcutStorage || event.key === null) replace(read())
  })
}

export function useShortcuts() {
  return useSyncExternalStore(subscribe, () => current)
}
export function storeBindings(next: Bindings) {
  const changed = actions.filter((id) => next[id] !== standard[id])
  if (changed.length)
    localStorage.setItem(
      shortcutStorage,
      JSON.stringify(Object.fromEntries(changed.map((id) => [id, next[id]])))
    )
  else localStorage.removeItem(shortcutStorage)
  replace(next)
}
function ignoreKey(e: KeyboardEvent) {
  return (
    e.isComposing ||
    e.keyCode === 229 ||
    e.key === 'Process' ||
    e.key === 'Dead' ||
    e.defaultPrevented ||
    e.getModifierState?.('AltGraph')
  )
}
export function resolveShortcut(e: KeyboardEvent, context?: 'boardSearch' | 'settings') {
  if (ignoreKey(e)) return
  // Some compact keyboards report the forward-delete key as NumpadDecimal.
  const key = e.key === 'Delete' || e.key === 'Backspace' ? e.key : e.code
  const id = byCode.get(
    codeFor(
      key === e.code
        ? e
        : { code: key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey }
    )
  )
  if (!id) return
  if (id !== 'save' && e.target && isEditable(e.target)) {
    // Let a panel handle its own modified shortcut without swallowing plain typing.
    const scoped =
      (context === 'boardSearch' && (id === 'search' || id === 'boardFind')) ||
      (context === 'settings' && id === 'settings') ||
      id === 'newTab'
    if (!scoped || !(e.ctrlKey || e.metaKey)) return
  }
  if (e.repeat && id !== 'zoomIn' && id !== 'zoomOut' && id !== 'nextItem' && id !== 'previousItem') return
  return id
}
export const tabModifier = mac ? 'Meta' : 'Control'
export function tabNumbers(keys: Bindings) {
  const taken = new Set(Object.values(keys))
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !taken.has('Mod+Digit' + n))
}
export function tabIndex(digit: number, count: number) {
  return (digit === 9 ? count : digit) - 1
}
// The native window owns close/reopen. Keep both chords reserved even
// while recording. A pre-existing Mod+T assignment overrides New Tab.
export function tabCommand(e: KeyboardEvent, native = desktop, apple = mac) {
  if (e.repeat || ignoreKey(e)) return
  if (native) {
    const key = codeFor(e, apple)
    if (key === 'Mod+KeyW') return 'close'
    if (key === 'Mod+Shift+KeyT') return 'restore'
    const digit = numberedTab.exec(key)
    if (digit && !byCode.has(key)) return Number(digit[1])
  }
  if (resolveShortcut(e) === 'newTab') return 'new'
}
export function matchesShortcut(e: KeyboardEvent, id: Shortcut) {
  return resolveShortcut(e) === id
}
// A focused tile always has its native keys. Prefer a user's explicit
// alternative over the built-in hint, and keep the hint if it is disabled.
export function shortcutLabel(id: Shortcut, focusedKey?: string) {
  if (focusedKey && (!current[id] || current[id] === standard[id])) return focusedKey
  return displayKeys(current[id])
}
export function withShortcut(label: string, id: Shortcut) {
  return current[id] ? label + ' · ' + shortcutLabel(id) : label
}
