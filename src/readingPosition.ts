import type { Item, Library } from './model'

// A card can drop out of the three recent destinations while someone is
// gathering references. Keep its place separately, with the same clear action.
const limit = 32
export type Page = { page: number; pages: number; zoom: number; offset?: number; slide?: true }
export type Playback = { seconds: number; duration: number }
export type Position = Page | Playback
export type Bookmark = { id: number; attachment: string; position: Position }
export const readingChanged = 'polka-reading'
const temporary = new Map<string, Bookmark[]>()
// Clearing must invalidate readers that have not yet written a first bookmark.
// Keep a local counter too, for windows where storage is unavailable or full.
const localClears = new Map<string, number>()

function revision(key: string) {
  const local = localClears.get(key) ?? 0
  try {
    return local + ':' + (localStorage.getItem(key + '.clear') ?? '')
  } catch {
    return String(local)
  }
}

export function readingKey(lib: Library) {
  const generation = lib.generation ?? lib.identity
  return generation && /^[a-f0-9]{32}$/.test(generation) ? 'polka.reading.' + generation : ''
}

const hash = (value: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
function valid(position: Position) {
  if (!position || typeof position !== 'object') return
  if ('page' in position) {
    const { page, pages, zoom, offset = 0 } = position
    if (
      Number.isSafeInteger(page) &&
      Number.isSafeInteger(pages) &&
      page >= 1 &&
      page <= pages &&
      Number.isFinite(offset) &&
      offset >= -0.5 &&
      offset < 1 &&
      [0.75, 1, 1.25, 1.5, 1.75].includes(zoom)
    ) {
      const location = offset ? { page, pages, zoom, offset } : { page, pages, zoom }
      return position.slide === true ? { ...location, slide: true as const } : location
    }
  } else {
    const { seconds, duration } = position
    if (
      Number.isFinite(seconds) &&
      seconds >= 0 &&
      seconds < duration &&
      Number.isFinite(duration) &&
      duration <= Number.MAX_SAFE_INTEGER
    )
      return { seconds, duration }
  }
}

export function bookmarks(key: string): Bookmark[] {
  if (!key) return []
  const memory = temporary.get(key)
  if (memory) return memory
  let raw
  try {
    raw = localStorage.getItem(key)
  } catch {
    temporary.set(key, [])
    return []
  }
  if (!raw || raw.length > 16 * 1024) return []
  try {
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    const entries: Bookmark[] = []
    for (const entry of list.slice(0, limit)) {
      if (!Number.isSafeInteger(entry?.id) || entry.id <= 0 || !hash(entry.attachment)) continue
      const position = valid(entry.position)
      if (position) entries.push({ id: entry.id, attachment: entry.attachment, position })
    }
    return entries
  } catch {
    return []
  }
}

function store(key: string, entries: Bookmark[]) {
  if (!key) return true
  // Don't overwrite a history we couldn't read, even if writes still work.
  if (entries.length && temporary.has(key)) temporary.set(key, entries)
  else {
    try {
      if (!entries.length) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(entries))
      temporary.delete(key)
    } catch {
      temporary.set(key, entries)
    }
  }
  window.dispatchEvent(new Event(readingChanged))
  return !temporary.has(key)
}

export function clearBookmarks(key: string) {
  if (!key) return true
  localClears.set(key, (localClears.get(key) ?? 0) + 1)
  if (!store(key, [])) return false
  try {
    // The marker contains no file IDs, content or timestamps.
    localStorage.setItem(key + '.clear', crypto.getRandomValues(new Uint32Array(2)).join('-'))
    return true
  } catch {
    return false
  }
}

function matches(entry: Bookmark, item: Item) {
  return (
    !item.trashed &&
    item.kind === 'file' &&
    item.state !== 'missing' &&
    entry.id === item.id &&
    entry.attachment === item.attachment
  )
}

export function positionFor(entries: Bookmark[], item: Item) {
  return entries.find((entry) => matches(entry, item))?.position
}

export function pruneBookmarks(key: string, items: Item[]) {
  const entries = bookmarks(key)
  if (!entries.length) return
  const stale = new Map(entries.map((entry) => [entry.id, entry]))
  for (const item of items) {
    const entry = stale.get(item.id)
    if (entry && matches(entry, item)) stale.delete(item.id)
    if (!stale.size) return
  }
  store(
    key,
    entries.filter((entry) => !stale.has(entry.id))
  )
}

export function beginReading(key: string, item: Item) {
  const { id, attachment } = item
  const opened = key && revision(key)
  let last = bookmarks(key).find((entry) => entry.id === id)
  const initial = last && matches(last, item) ? last.position : undefined
  const save = (next: Position) => {
    const position = valid(next)
    if (!key || !position || !hash(attachment) || !Number.isSafeInteger(id) || id <= 0) return
    const updated = { id, attachment, position }
    if (opened !== revision(key)) return
    if (!matches(updated, item) || JSON.stringify(updated) === JSON.stringify(last)) return
    const entries = bookmarks(key)
    // Another window cleared history, replaced the file or moved on. A late
    // pause/close from this reader must not undo the newer choice.
    const current = entries.find((entry) => entry.id === id)
    if (JSON.stringify(current) !== JSON.stringify(last)) return
    last = updated
    store(key, [updated, ...entries.filter((entry) => entry.id !== id).slice(0, limit - 1)])
  }
  return { initial, save, temporary: () => temporary.has(key) }
}
