import type { Api, LinkPreview } from './api'
import type { Item } from './model.ts'
import { appendNoteLink, appendNoteTask, noteURL, parseCardNotes, type NoteLink } from './cardNotes.ts'

export type EntryKind = 'task' | 'link' | 'image'
export type SideDraft = { kind: EntryKind; value: string }

export function additionalLines(body: string, entry?: SideDraft) {
  const value = entry?.value.trim()
  if (!entry || !value) return { body }
  const tasks = entry.kind === 'task'
  const additions: string[] = []
  if (tasks) additions.push(appendNoteTask('', value))
  else {
    const urls = Array.from(new Set(value.split(/\s+/)))
    if (!urls.every(noteURL)) return { body, issue: 'invalid' as const }
    const existing = new Set(parseCardNotes(body).links.map((l) => l.url))
    for (const url of urls) {
      if (existing.has(url)) continue
      const isImage =
        entry.kind === 'image' || /\.(?:png|webp|gif|jpe?g|avif|bmp)$/i.test(url.split(/[?#]/, 1)[0])
      additions.push(appendNoteLink('', url, '', isImage))
    }
    if (!additions.length) return { body, issue: 'duplicate' as const }
  }
  const lines = body.match(/\r\n?|\n/)?.[0] ?? '\n'
  const text = body + (body && !/[\r\n]$/.test(body) ? lines : '') + additions.join(lines)
  // Never append a task invisibly inside an unfinished fenced example.
  const parsed = parseCardNotes(text)
  const last = (tasks ? parsed.tasks : parsed.links).at(-1)
  if (last?.line !== text.split(/\r\n?|\n/).length - 1) return { body, issue: 'code' as const }
  return { body: text }
}

function exactAddress(raw: string) {
  try {
    return new URL(raw).href
  } catch {
    return raw
  }
}

// Fragments can identify different moments in the same tutorial. Do not mix
// those timestamps or merge addresses that only share a host.
export function relatedItems(items: Item[], urls: string[], current: number) {
  const matches = new Map<string, Item>()
  if (!urls.length) return matches
  const wanted = new Set(urls)
  for (const item of items) {
    if (item.id === current || item.trashed || !item.url || !wanted.has(item.url)) continue
    if (!matches.has(item.url) || !matches.get(item.url)?.cover) matches.set(item.url, item)
  }
  // An exact match without artwork should not hide a local cover on the
  // equivalent root URL. Normalize only the requested URLs, not the library.
  const aliases = new Map<string, string[]>()
  for (const url of wanted) {
    if (matches.get(url)?.cover) continue
    const address = exactAddress(url)
    for (const candidate of address.endsWith('/') ? [address, address.slice(0, -1)] : [address]) {
      if (candidate === url || exactAddress(candidate) !== address) continue
      const row = aliases.get(candidate) ?? []
      row.push(url)
      aliases.set(candidate, row)
    }
  }
  if (!aliases.size) return matches
  for (const item of items) {
    if (item.id === current || item.trashed || !item.url) continue
    for (const url of aliases.get(item.url) ?? []) {
      const saved = matches.get(url)
      if (!saved || (!saved.cover && item.cover)) matches.set(url, item)
    }
  }
  return matches
}

type Lookups = Map<string, Promise<LinkPreview>>
const pending = new WeakMap<Api, Lookups>()
export function freshLinks(api: Api, links: NoteLink[], previous: string, items: Item[], current: number) {
  const old = new Set(parseCardNotes(previous).links.map((link) => link.url))
  const next = new Set<string>()
  for (const { url } of links) {
    if (next.size >= 24) break
    if (!old.has(url)) next.add(url)
  }
  const saved = relatedItems(items, Array.from(next), current)
  return new Map(
    Array.from(next)
      .filter((url) => !saved.get(url)?.cover)
      .map((url) => [url, refreshRelated(api, url)])
  )
}

export function refreshRelated(api: Api, url: string) {
  const running: Lookups = pending.get(api) ?? new Map<string, Promise<LinkPreview>>()
  pending.set(api, running)
  if (running.has(url)) return running.get(url)!
  const request = api
    .linkPreview(url, true)
    .catch(() => ({ title: '', description: '', image: '' }))
    .finally(() => running.delete(url))
  running.set(url, request)
  return request
}

export function pendingPreview(api: Api, url: string) {
  return pending.get(api)?.get(url)
}
