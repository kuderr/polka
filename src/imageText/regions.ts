import { alias, filterItems, type BodyHits, type Item, type Library } from '../model.ts'
import { parseTagQuery } from '../tags.ts'

export type Word = { text: string; x: number; y: number; width: number; height: number }
export type Recognize = (id: number, original: string) => Promise<Word[]>
export type Scan = { original: string; words?: Word[]; text: string }
export type Scans = ReadonlyMap<number, Scan>
export const imageLimit = 100

// Only uploaded originals and explicitly saved covers, including extension
// screenshots. Never search a downloaded preview, Trash or a clipboard draft.
export function savedImage(item: Item) {
  if (item.trashed || !item.cover) return ''
  // An older manual cover may have only a thumbnail. The attachment behind
  // that replacement is a different picture.
  if (item.originalCover) return item.originalCover
  return item.kind === 'image' && !((item.manual ?? 0) & 2) ? item.attachment : ''
}

export function recentImages(items: readonly Item[]) {
  // The catalog arrives newest ID first. Bound both work and retained results.
  const targets = new Map<number, string>()
  for (const item of items) {
    const original = savedImage(item)
    if (original) targets.set(item.id, original)
    if (targets.size === imageLimit) break
  }
  return targets
}

export async function scan(recognize: Recognize, id: number, original: string): Promise<Scan> {
  try {
    const words = await recognize(id, original)
    return { original, words, text: alias(words.map((word) => word.text).join(' ')) }
  } catch {
    // Don't retain or display framework diagnostics, asset paths or text.
    return { original, text: '' }
  }
}

export function regions(words: readonly Word[], query: string) {
  const terms = alias(query).split(/\s+/).filter(Boolean)
  return words.filter((word) => terms.some((term) => alias(word.text).includes(term)))
}

// The ordinary shelf has already applied scope, kind, tags and ordering.
// Label only results that actually depend on the picture. Pass the viewer
// just the query terms it can highlight, never metadata-only terms or tags.
export function imageMatches(
  items: Item[],
  query: string,
  lib: Pick<Library, 'folders' | 'tags'>,
  scans?: Scans,
  bodies?: BodyHits
) {
  if (!scans?.size || !query) return
  const text = parseTagQuery(query, lib.tags).text
  if (!text) return
  const candidates = items.filter((item) => scans.get(item.id)?.text)
  const authored = new Set(filterItems(candidates, text, lib.folders, bodies))
  const matches = new Map<number, string>()
  const terms = text.split(/\s+/).filter(Boolean)
  for (const item of candidates) {
    if (authored.has(item)) continue
    const picture = scans.get(item.id)!.text
    const matched = terms.filter((term) => picture.includes(alias(term)))
    if (matched.length) matches.set(item.id, matched.join(' '))
  }
  return matches
}
