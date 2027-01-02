import { tr } from './i18n.ts'
import { containsAccessData } from '../extension/privacy.js'
export type Folder = { id: number; parent: number; name: string }
export type Plan = { id: number; name: string }
export type Step = { plan: number; item: number; position: number; done: number }
export type Tag = {
  id: number
  name: string
  color: string
  trashed: number
  version: number
  count: number
  boards: number
  pins: number
}
export type TagAssignment = { tag_ids?: number[]; tag_names?: string[] }
export type RemovedGroup = { id: number; name: string; version: number; count?: number }
export type Item = {
  id: number
  folder: number
  title: string
  kind: 'link' | 'image' | 'file' | 'note'
  url: string
  description: string
  body: string
  bodyPartial?: true
  bodyByteLength?: number
  filename: string
  attachment: string
  cover: string
  originalCover?: string
  manual?: number
  size: number
  state: 'fetching' | 'pending' | 'ready' | 'missing'
  created: number
  updated: number
  trashed: number
  tagIds?: number[]
}
export type BoardInfo = { id: number; scope: number; name: string; version: number }
export type ShelfOrder = { scope: number; version: number; ids: number[] }
export type Library = {
  identity?: string
  generation?: string
  agentMode?: number
  agentModeMax?: number
  tags?: Tag[]
  itemTags?: [number, number][]
  materialFilters?: boolean
  hasEntityTrash?: boolean
  entityTrash?: { folders: RemovedGroup[]; studyLists: RemovedGroup[] }
  boardHistory?: boolean
  boardPlacement?: boolean
  treeMoves?: boolean
  boards?: BoardInfo[]
  trashedBoards?: BoardInfo[]
  orders?: ShelfOrder[]
  rev: number
  instance?: string
  delta?: boolean
  removed?: number[]
  items: Item[]
  folders: Folder[]
  plans: Plan[]
  steps: Step[]
  previews: boolean
}
export function applyChanges(current: Library, next: Library): Library {
  if (!next.delta) return next
  const { items, delta, removed, ...rest } = next
  if (!items.length && !removed?.length) return { ...rest, items: current.items }
  // Both SQL projections are ordered by descending ID. Most writes change a
  // single card. Copy the array once and keep every other object unchanged.
  const base = current.items
  if (items.length === 1 && !removed?.length) {
    const card = items[0]
    let low = 0,
      high = base.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (base[mid].id > card.id) low = mid + 1
      else high = mid
    }
    if (low === 0 && base[0]?.id !== card.id) return { ...rest, items: items.concat(base) }
    const merged = base.slice()
    if (base[low]?.id === card.id) merged[low] = card
    else merged.splice(low, 0, card)
    return { ...rest, items: merged }
  }
  // Merge the two descending streams. An incoming card always takes
  // precedence, even if its ID was also removed within the same revision.
  const gone = removed?.length ? new Set(removed) : undefined
  const merged: Item[] = new Array(Math.max(base.length, items.length))
  let j = 0,
    count = 0
  for (const card of base) {
    while (j < items.length && items[j].id > card.id) merged[count++] = items[j++]
    if (j < items.length && items[j].id === card.id) merged[count++] = items[j++]
    else if (!gone?.has(card.id)) merged[count++] = card
  }
  while (j < items.length) merged[count++] = items[j++]
  merged.length = count
  return { ...rest, items: merged }
}
export type Entry = TagAssignment & { url?: string; body?: string; title?: string; screenshot?: string }
export type Outcome = { id: number; count: number; ids: number[]; duplicates: number[] }
export type Place =
  | { type: 'all' | 'folder' | 'inbox' | 'plan' | 'trash'; id: number }
  | { type: 'collection'; id: number; generation: string }
export type Destination = TagAssignment & { folder: number; plan: number }
export const empty: Library = { rev: 0, folders: [], items: [], plans: [], steps: [], previews: true }
export const all: Place = { type: 'all', id: 0 }
export function webURL(s: string) {
  if (/\s/.test(s) || !/^https?:\/\//i.test(s)) return false
  try {
    const u = new URL(s)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !!u.hostname
  } catch {
    return false
  }
}
export function parseInput(input: string): Entry[] {
  const t = input.trim()
  if (!t) return []
  const tokens = t.split(/\s+/)
  if (tokens.every(webURL)) return tokens.map((url) => ({ url }))
  const lines = t
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (lines.length > 1) {
    const links = lines.map((line) => line.replace(/^(?:[-*•]|\d+[).])\s+/, ''))
    if (links.every(webURL)) return links.map((url) => ({ url }))
  }
  return [{ body: t }]
}
export function dropped(data: DataTransfer): Array<Entry | File> {
  const files = Array.from(data.files)
  if (files.length) return files
  const uris = data
    .getData('text/uri-list')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('#'))
  return parseInput(uris.join('\n') || data.getData('text/plain'))
}
export function containsSecret(text: string) {
  return containsAccessData(text, /\bvimeo\.com\//i.test(text))
}
// Restoring a ZIP is offline. Only an explicit request queues public links
// with missing previews. Never send text, existing images or signed URLs.
export function missingCovers(items: Item[]) {
  const ids = []
  for (const i of items) {
    if (
      i.kind !== 'link' ||
      i.trashed ||
      i.cover ||
      i.originalCover ||
      (i.manual ?? 0) & 2 ||
      (i.state !== 'ready' && i.state !== 'missing') ||
      containsSecret(i.url)
    )
      continue
    try {
      const u = new URL(i.url)
      if (
        !['http:', 'https:'].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.port ||
        !u.hostname.includes('.') ||
        /(?:\.local|\.localhost|\.internal|\.home|\.lan|\.test|\.invalid|\.onion|\.example|\.\d+)\.?$/i.test(
          u.hostname
        )
      )
        continue
      ids.push(i.id)
    } catch {
      /* malformed archived link */
    }
  }
  return ids
}
export function sensitive(text: string) {
  // An automatic collection session is stricter than an explicit export or bookmark.
  return (
    text.length > 65536 ||
    /^(?:\d{4,8}|[a-z0-9+/_=-]{32,})$/i.test(text.trim()) ||
    /secret\s*[:= ]/i.test(text) ||
    containsSecret(text)
  )
}
export function excerpt(i: Item) {
  const line = (i.body || i.description || '')
    .trim()
    .split('\n', 1)[0]
    .replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/gi, '$1')
    .replace(/^#+\s*/, '')
    .trim()
  if (line && line !== i.title && !webURL(line)) return line
  if (i.title === domain(i.url)) {
    try {
      const path = new URL(i.url).pathname.split('/').filter(Boolean)
      const last = decodeURIComponent(path.at(-1) || '').replace(/[-_]+/g, ' ')
      if (last.length > 2) return last
    } catch {
      /* An invalid escape in a URL should not break the grid. */
    }
  }
  return ''
}
export function domain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
export function source(i: Item) {
  if (i.kind === 'link') {
    const host = domain(i.url)
    return host.endsWith('.chatgpt.site') ? 'chatgpt.site' : host
  }
  if (i.kind === 'note') return tr('Заметка')
  return (
    (i.kind === 'image'
      ? tr('Изображение')
      : i.filename.includes('.')
        ? i.filename.split('.').at(-1)?.toUpperCase()
        : tr('Файл')) +
    ' · ' +
    size(i.size)
  )
}
export function size(bytes: number) {
  if (bytes < 1024) return bytes + ' ' + tr('Б')
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' ' + tr('КБ')
  return (bytes / 1048576).toFixed(1) + ' ' + tr('МБ')
}
export function chain(folders: Folder[], id: number) {
  const result: Folder[] = []
  const seen = new Set<number>()
  while (id && !seen.has(id)) {
    seen.add(id)
    const f = folders.find((f) => f.id === id)
    if (!f) break
    result.unshift(f)
    id = f.parent
  }
  return result
}
export function descend(folders: Folder[], root: number) {
  const set = new Set([root])
  let last = 0
  while (last !== set.size) {
    last = set.size
    for (const f of folders) if (set.has(f.parent)) set.add(f.id)
  }
  return set
}
export function tree(folders: Folder[]) {
  const map = new Map<number, Folder[]>()
  for (const f of folders) {
    let rows = map.get(f.parent)
    if (!rows) {
      rows = []
      map.set(f.parent, rows)
    }
    rows.push(f)
  }
  const out: (Folder & { depth: number })[] = []
  const stack = (map.get(0) ?? []).map((f) => ({ ...f, depth: 0 })).reverse()
  while (stack.length) {
    const f = stack.pop()!
    out.push(f)
    stack.push(...(map.get(f.id) ?? []).map((c) => ({ ...c, depth: f.depth + 1 })).reverse())
  }
  return out
}
export function label(lib: Library, p: Place): string {
  if (p.type === 'collection') return tr('Подборки')
  return p.type === 'all'
    ? tr('Все материалы')
    : p.type === 'inbox'
      ? tr('Входящие')
      : p.type === 'trash'
        ? tr('Корзина')
        : p.type === 'folder'
          ? (lib.folders.find((f) => f.id === p.id)?.name ?? tr('Папка'))
          : (lib.plans.find((f) => f.id === p.id)?.name ?? tr('План'))
}
export function alias(t: string) {
  return t.normalize().toLowerCase().replaceAll('ё', 'е')
}
// applyChanges preserves object identity only for unchanged cards. Keep that
// index across keystrokes, but resolve folder names independently on each query
// because a parent rename does not replace its cards.
// Bound the duplicate normalized text even for a library of large documents.
// A WeakMap alone keeps every cached value alive while its card is on the shelf.
const searchBudget = 20 * 1024 * 1024
let searchText = new WeakMap<Item, string>()
let cachedCharacters = 0
let searchExpiry: ReturnType<typeof setTimeout> | undefined
export function releaseSearchText() {
  clearTimeout(searchExpiry)
  searchExpiry = undefined
  searchText = new WeakMap()
  cachedCharacters = 0
}
function searchable(item: Item) {
  let text = searchText.get(item)
  if (text === undefined) {
    text = alias(
      [item.title, item.bodyPartial ? '' : item.body, item.url, item.description, item.filename].join(' ')
    )
    // Do not retain a second full copy of very long notes.
    if (text.length <= 32768 && cachedCharacters + text.length <= searchBudget) {
      searchText.set(item, text)
      cachedCharacters += text.length
    }
  }
  return text
}
export type BodyHits = ReadonlyMap<number, ReadonlySet<string>>
export type ImageTexts = ReadonlyMap<number, { text: string }>
export function filterItems(
  items: Item[],
  query: string,
  folders: Folder[],
  bodies?: BodyHits,
  images?: ImageTexts
) {
  const q = alias(query.trim()).split(/\s+/).filter(Boolean)
  if (!q.length) return items
  clearTimeout(searchExpiry)
  searchExpiry = setTimeout(releaseSearchText, 30000)
  // Node's test runner should not wait for a browser cache to expire.
  if (typeof searchExpiry === 'object') searchExpiry.unref()
  const byId = new Map(folders.map((f) => [f.id, f]))
  const paths = new Map<number, string>()
  function folderPath(id: number) {
    if (!id) return ''
    const saved = paths.get(id)
    if (saved !== undefined) return saved
    const names: string[] = []
    const seen = new Set<number>()
    for (let folder = byId.get(id); folder && !seen.has(folder.id); folder = byId.get(folder.parent)) {
      seen.add(folder.id)
      names.push(folder.name)
    }
    const path = alias(names.join(' '))
    paths.set(id, path)
    return path
  }
  return items.filter((it) => {
    const text = searchable(it)
    const folder = folderPath(it.folder)
    for (const word of q)
      if (
        !text.includes(word) &&
        !folder.includes(word) &&
        !(it.bodyPartial && bodies?.get(it.id)?.has(word)) &&
        !images?.get(it.id)?.text.includes(word)
      )
        return false
    return true
  })
}
export function moveOrder(ids: number[], source: number, target: number) {
  const out = ids.slice(),
    pos = ids.indexOf(source),
    end = ids.indexOf(target)
  if (pos < 0 || end < 0 || pos === end) return ids
  out.splice(pos, 1)
  out.splice(end, 0, source)
  return out
}
export const isEditable = (t: EventTarget | null) =>
  t instanceof Element &&
  !!t.closest(
    'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox],[role=combobox],[role=listbox],[role=option]'
  )
export const prettyKey = (s: string) =>
  s
    .replace(
      /CommandOrControl|CmdOrCtrl|CmdOrControl/gi,
      /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
    )
    .replace('Alt', /Mac/.test(navigator.platform) ? '⌥' : 'Alt')
    .replace('Key', '')
export const cmdKey = () => prettyKey('CommandOrControl')
