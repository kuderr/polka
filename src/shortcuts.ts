import { useSyncExternalStore } from 'react'
import extension from '../extension/manifest.json' with { type: 'json' }
import { isTauri } from '@tauri-apps/api/core'
import { isEditable } from './model.ts'

// These actions arrived after the first customizable shortcuts. An existing
// preference may already own their default key, including on an older device.
function additionalDefaults(desktop: boolean) {
  return {
    gallery: desktop ? 'Mod+Digit4' : 'Shift+KeyI',
    inbox: 'Shift+KeyU',
    nextItem: 'KeyJ',
    previousItem: 'KeyK',
    openItem: 'KeyI',
    shelfSelect: 'KeyX',
    shelfMove: 'KeyM',
    shelfToday: 'Shift+KeyT',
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
  }
}

// Store physical key codes. Switching between keyboard layouts must not move a shortcut.
export function defaults(desktop: boolean) {
  return {
    add: desktop ? 'Mod+KeyN' : 'Shift+KeyN',
    search: 'Mod+KeyK',
    sidebar: 'Mod+KeyB',
    settings: 'Mod+Comma',
    grid: desktop ? 'Mod+Digit1' : 'Shift+KeyG',
    list: desktop ? 'Mod+Digit2' : 'Shift+KeyL',
    board: desktop ? 'Mod+Digit3' : 'Shift+KeyB',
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
    ...additionalDefaults(desktop),
  }
}

export type Bindings = ReturnType<typeof defaults>
export type Shortcut = keyof Bindings
export type BindingId = Shortcut | 'quick'
export type BindingIssue = 'unsupported' | 'modifier' | 'global' | 'reserved' | 'conflict'
type Problem = { issue: BindingIssue; other?: BindingId }
type Press = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>
const desktop = isTauri()
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const standard = defaults(desktop)
export const actions = Object.keys(standard) as Shortcut[]
const additions = Object.keys(additionalDefaults(desktop)) as Shortcut[]
export const shortcutGroups = {
  navigation: ['add', 'search', 'sidebar', 'settings', 'inbox', 'grid', 'list', 'gallery', 'board'],
  browsing: ['nextItem', 'previousItem', 'openItem'],
  shelf: ['shelfSelect', 'shelfMove', 'shelfToday'],
  card: ['editCard', 'save'],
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

// Preserve old bindings when a browser does deliver its own window/tab keys.
// An alternative disappears as soon as the user changes that action.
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
function lookup(keys: Bindings, native: boolean) {
  const map = new Map(aliases(keys))
  if (!native) {
    const web = defaults(false),
      app = defaults(true)
    for (const id of actions) {
      if (app[id] !== web[id] && keys[id] === web[id]) map.set(app[id], id)
    }
  }
  for (const id of actions) if (keys[id]) map.set(keys[id], id)
  return map
}

const keyPattern =
  /^(?:(?:Mod|Ctrl)\+)?(?:Alt\+)?(?:Shift\+)?(?:Key[A-Z]|Digit\d|F(?:[1-9]|1[0-9]|2[0-4])|Enter|Space|Delete|Comma|Period|Minus|Equal|Slash|Semicolon|Quote|Backquote|BracketLeft|BracketRight|Backslash)$/
export const extensionCommands = extension.commands
const extensionKeys = new Set(
  Object.values(extensionCommands).map((cmd) => fromGlobal(cmd.suggested_key.default))
)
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
  ...extensionKeys,
  'F2',
  'Shift+F10',
  'F5',
  'F11',
  'F12',
])
const browserKeys =
  /^(?:Mod\+(?:Digit[0-9]|Key[HLNOPTU]|Minus|Equal|Shift\+Key[BCIJNPT])|Alt\+Key[DF]|F[136])$/
export function bindingIssue(
  id: BindingId,
  key: string,
  keys: Bindings,
  quick: string,
  native = desktop
): Problem | undefined {
  if (!key) return
  if (!keyPattern.test(key)) return { issue: 'unsupported' }
  if (protectedKeys.has(key) || (!native && browserKeys.test(key))) return { issue: 'reserved' }
  const main = /^(Mod|Ctrl)\+/.test(key)
  if (id === 'quick' && key.split('+').length < 3 && !/^F(?:1[3-9]|2[0-4])$/.test(key))
    return { issue: 'global' }
  if (id === 'save' && !main) return { issue: 'modifier' }
  // Keep the editor's select/cut/copy/paste/undo and word deletion intact.
  if (id === 'save' && (/^(?:Mod|Ctrl)\+(?:Shift\+)?Key[ACVXYZ]$/.test(key) || key.endsWith('+Delete')))
    return { issue: 'reserved' }
  if (key === 'Enter' || key === 'Shift+Enter') return { issue: 'reserved' }
  if (id === 'remove' && !main && !key.startsWith('Alt+') && key !== 'Delete') return { issue: 'modifier' }
  // Resetting one binding also restores its aliases. For example, Ctrl+Y
  // could now belong to another command after Redo was remapped.
  const taken = lookup(keys, native)
  const candidates = [key]
  if (id !== 'quick') {
    for (const [extra, owner] of aliases({ ...keys, [id]: key })) {
      if (id === owner) candidates.push(extra)
    }
  }
  for (const candidate of candidates) {
    if (id !== 'quick' && quick === candidate) return { issue: 'conflict', other: 'quick' }
    const other = taken.get(candidate)
    if (other && other !== id) return { issue: 'conflict', other }
  }
  // Space and its variants select a focused card or pan the board. Only a
  // native system shortcut can reliably receive them before the page does.
  if (id !== 'quick' && key.endsWith('Space')) return { issue: 'reserved' }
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
      // Betas allowed overriding the platform context menu. Keep the rest of the user's map.
      // A new extension default must not reset unrelated user shortcuts.
      keys[id] = change[id] === 'Shift+F10' || extensionKeys.has(change[id]) ? '' : change[id]
      assigned.add(keys[id])
    }
    // Keep every explicit choice, including swaps and disabled shortcuts.
    // Only an implicit, newly introduced default yields to an older assignment.
    for (const id of additions) {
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
let byCode = lookup(current, desktop)
const listeners = new Set<() => void>()
function replace(next: Bindings) {
  current = next
  byCode = lookup(next, desktop)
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
export function resolveShortcut(e: KeyboardEvent, insideSearch = false) {
  if (
    e.isComposing ||
    e.keyCode === 229 ||
    e.key === 'Process' ||
    e.key === 'Dead' ||
    e.defaultPrevented ||
    e.getModifierState?.('AltGraph')
  )
    return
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
    // Board search can switch to library search or reselect its own query.
    // Plain typing (including a remapped single key) must stay in the field.
    if (!insideSearch || (id !== 'search' && id !== 'boardFind') || !(e.ctrlKey || e.metaKey)) return
  }
  if (e.repeat && id !== 'zoomIn' && id !== 'zoomOut' && id !== 'nextItem' && id !== 'previousItem') return
  return id
}
export function matchesShortcut(e: KeyboardEvent, id: Shortcut) {
  return resolveShortcut(e) === id
}
export function shortcutLabel(id: Shortcut) {
  return displayKeys(current[id])
}
export function withShortcut(label: string, id: Shortcut) {
  return current[id] ? label + ' · ' + shortcutLabel(id) : label
}
