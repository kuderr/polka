export type Folder = { id: number; parent: number; name: string }
export type Plan = { id: number; name: string }
export type Step = { plan: number; item: number; position: number; done: number }
export type Item = {
  id: number
  folder: number
  title: string
  kind: 'link' | 'image' | 'file' | 'note'
  url: string
  description: string
  body: string
  filename: string
  attachment: string
  cover: string
  originalCover?: string
  size: number
  state: 'fetching' | 'pending' | 'ready' | 'missing'
  created: number
  updated: number
  trashed: number
}
export type BoardInfo = { id: number; scope: number; name: string; version: number }
export type ShelfOrder = { scope: number; version: number; ids: number[] }
export type Library = {
  identity?: string
  agentMode?: number
  boards?: BoardInfo[]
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
  const seen = new Set(items.map((i) => i.id))
  for (const id of removed || []) seen.add(id)
  const unchanged = current.items.filter((i) => !seen.has(i.id))
  // Both arrays arrive in descending ID order. Keep the references for unchanged cards.
  if (!unchanged.length || (items.length && items.at(-1)!.id > unchanged[0].id))
    return { ...rest, items: items.concat(unchanged) }
  const merged = items.concat(unchanged)
  merged.sort((a, b) => b.id - a.id)
  return { ...rest, items: merged }
}
export type Entry = { url?: string; body?: string; title?: string; screenshot?: string }
export type Outcome = { id: number; count: number; ids: number[]; duplicates: number[] }
export type Place = { type: 'all' | 'folder' | 'inbox' | 'plan' | 'trash'; id: number }
export type Destination = { folder: number; plan: number }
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
export function sensitive(text: string) {
  return (
    text.length > 65536 ||
    /^(?:\d{4,8}|[a-z0-9+/_=-]{32,})$/i.test(text.trim()) ||
    /(?:password|пароль|secret|access[_ -]?token|bearer)\s*[:= ]|-----BEGIN [\w ]*PRIVATE KEY|(?:^|\s)(?:sk-|ghp_|github_pat_|xox[bp]-)\S{10,}|[?&#](?:key|clip|pass|token|access_token|auth|code|sig|signature|x-amz-signature)=/i.test(
      text
    )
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
  if (i.kind === 'note') return 'Заметка'
  return (
    (i.kind === 'image'
      ? 'Изображение'
      : i.filename.includes('.')
        ? i.filename.split('.').at(-1)?.toUpperCase()
        : 'Файл') +
    ' · ' +
    size(i.size)
  )
}
export function size(bytes: number) {
  if (bytes < 1024) return bytes + ' Б'
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' КБ'
  return (bytes / 1048576).toFixed(1) + ' МБ'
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
  return p.type === 'all'
    ? 'Все материалы'
    : p.type === 'inbox'
      ? 'Входящие'
      : p.type === 'trash'
        ? 'Корзина'
        : p.type === 'folder'
          ? (lib.folders.find((f) => f.id === p.id)?.name ?? 'Папка')
          : (lib.plans.find((f) => f.id === p.id)?.name ?? 'План')
}
export function alias(t: string) {
  return t.toLowerCase().replaceAll('ё', 'е')
}
export function filterItems(items: Item[], query: string, folders: Folder[]) {
  const q = alias(query.trim()).split(/\s+/).filter(Boolean)
  if (!q.length) return items
  const names = new Map(
    folders.map((f) => [
      f.id,
      chain(folders, f.id)
        .map((x) => x.name)
        .join(' '),
    ])
  )
  return items.filter((it) => {
    const s = alias([it.title, it.body, it.url, it.description, it.filename, names.get(it.folder)].join(' '))
    return q.every((t) => s.includes(t))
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
  t instanceof HTMLElement && !!t.closest('input,textarea,select,[contenteditable=true]')
export const prettyKey = (s: string) =>
  s
    .replace(
      /CommandOrControl|CmdOrCtrl|CmdOrControl/gi,
      /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
    )
    .replace('Alt', /Mac/.test(navigator.platform) ? '⌥' : 'Alt')
    .replace('Key', '')
export const cmdKey = () => prettyKey('CommandOrControl')
