import { alias, label, tree, type BoardInfo, type Library, type Place } from '../model.ts'
import { tr } from '../i18n.ts'

export type Location = Place | { type: 'board'; id: number; scope: number }
type CollectionNames = readonly { id: number; name: string }[]
export const boardLocation = ({ id, scope }: Pick<BoardInfo, 'id' | 'scope'>): Location => ({
  type: 'board',
  id,
  scope,
})
// An empty canvas has no durable ID until the first edit.
export const keyOf = (to: Location) =>
  to.type === 'board' && !to.id ? 'empty:' + to.scope : to.type + ':' + to.id

export function available(lib: Library, to: Location, rules: CollectionNames = []) {
  switch (to.type) {
    case 'collection':
      return to.generation === (lib.generation ?? lib.identity) && rules.some((c) => c.id === to.id)
    case 'folder':
      return lib.folders.some((f) => f.id === to.id)
    case 'plan':
      return lib.plans.some((p) => p.id === to.id)
    case 'board':
      return to.id
        ? !!lib.boards?.some((b) => b.id === to.id)
        : !!lib.boards &&
            !lib.boards.some((b) => b.scope === to.scope) &&
            (to.scope <= 0 || lib.folders.some((f) => f.id === to.scope))
    default:
      return true
  }
}

type Tab<State> = { to: Location; state?: State }
export type Tabs<State> = {
  open: Tab<State>[]
  recent: string[]
  closed: (Tab<State> & { index: number })[]
}

export function startTabs<State>(to: Location): Tabs<State> {
  return { open: [{ to }], recent: [keyOf(to)], closed: [] }
}

function without(keys: string[], key: string) {
  return keys.filter((id) => id !== key)
}

// Tree navigation, a newly saved canvas and external deletions can change
// the active destination without a tab action. Never add a tab implicitly.
export function reconcile<State>(
  tabs: Tabs<State>,
  lib: Library,
  current: Location,
  rules: CollectionNames = []
): Tabs<State> {
  const active = tabs.recent[0]
  const key = keyOf(current)
  // A deletion can make the shelf fall back to another open place. Keep
  // that tab in its original slot, including its saved search or camera.
  const reuse = active !== key && tabs.recent.includes(key)
  const open = tabs.open.flatMap((tab) => {
    const id = keyOf(tab.to)
    if (id === key) return [tab]
    if (id === active) return reuse ? [] : [{ to: current }]
    return available(lib, tab.to, rules) ? [tab] : []
  })
  const closed = tabs.closed.filter(({ to }) => keyOf(to) !== key && available(lib, to, rules))
  if (active === key && open.length === tabs.open.length && closed.length === tabs.closed.length) return tabs
  const keep = new Set(open.map(({ to }) => keyOf(to)))
  return { open, recent: [key, ...tabs.recent.filter((id) => id !== key && keep.has(id))], closed }
}

export function openTab<State>(
  tabs: Tabs<State>,
  to: Location,
  state?: State,
  mode: 'open' | 'restore' | 'background' = 'open'
): Tabs<State> {
  const key = keyOf(to)
  const existing = tabs.open.some((tab) => keyOf(tab.to) === key)
  if (key === tabs.recent[0] || (existing && mode === 'background')) return tabs
  const open = tabs.open.map((tab) =>
    mode !== 'background' && keyOf(tab.to) === tabs.recent[0] ? { to: tab.to, state } : tab
  )
  if (!existing) {
    const saved = mode === 'restore' && tabs.closed.find((tab) => keyOf(tab.to) === key)
    if (saved) open.splice(saved.index, 0, { to, state: saved.state })
    else open.push({ to })
  }
  return {
    open,
    recent: mode === 'background' ? [...tabs.recent, key] : [key, ...without(tabs.recent, key)],
    closed: tabs.closed.filter((tab) => keyOf(tab.to) !== key),
  }
}

export function closeTab<State>(tabs: Tabs<State>, key: string, state?: State): Tabs<State> {
  const index = tabs.open.findIndex(({ to }) => keyOf(to) === key)
  if (index < 0 || tabs.open.length === 1) return tabs
  const tab = tabs.open[index]
  const closed = { to: tab.to, state: key === tabs.recent[0] ? state : tab.state, index }
  return {
    open: tabs.open.filter((_, i) => i !== index),
    recent: without(tabs.recent, key),
    closed: [closed, ...tabs.closed.slice(0, 9)],
  }
}

export function catalog(lib: Library, rules: CollectionNames = []) {
  const generation = lib.generation ?? lib.identity
  const collections = new Map(rules.map((c) => [c.id, c.name]))
  const paths = new Map<number, string>([
    [-1, tr('Входящие')],
    [0, tr('Все материалы')],
  ])
  const names = new Map<number, string>()
  const parents = new Map<number, number>()
  for (const folder of tree(lib.folders)) {
    const path = folder.parent ? paths.get(folder.parent) + ' › ' : ''
    paths.set(folder.id, path + folder.name)
    names.set(folder.id, folder.name)
    parents.set(folder.id, folder.parent)
  }
  const boards = new Map(lib.boards?.map((b) => [b.id, b]))
  function describe(to: Location) {
    const board =
      boards.get(to.id) ?? (to.type === 'board' ? lib.trashedBoards?.find((b) => b.id === to.id) : undefined)
    const name =
      to.type === 'board'
        ? (board?.name ?? tr('Доска'))
        : to.type === 'folder'
          ? (names.get(to.id) ?? tr('Папка'))
          : to.type === 'collection' && to.generation === generation
            ? (collections.get(to.id) ?? label(lib, to))
            : label(lib, to)
    const parent =
      to.type === 'board'
        ? paths.get(board?.scope ?? to.scope)
        : to.type === 'folder'
          ? paths.get(parents.get(to.id) ?? 0)
          : ''
    return { to, name, key: keyOf(to), parent: parent ?? '' }
  }
  // The searchable list is built only while the picker is open.
  function choices() {
    const destinations: Location[] = [
      { type: 'all', id: 0 },
      { type: 'inbox', id: 0 },
      ...Array.from(names.keys(), (id) => ({ type: 'folder' as const, id })),
      ...Array.from(boards.values(), boardLocation),
      ...(generation ? rules.map(({ id }) => ({ type: 'collection' as const, generation, id })) : []),
    ]
    return destinations.map(describe).map((entry) => ({
      ...entry,
      terms: alias(entry.name + ' ' + entry.parent),
    }))
  }
  return { describe, choices }
}

export type Catalog = ReturnType<typeof catalog>
export type Entry = ReturnType<Catalog['describe']>
