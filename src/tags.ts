import { filterItems, type BodyHits, type ImageTexts, type Item, type Library, type Tag } from './model.ts'

export type TagChoice = { ids: number[]; names: string[] }
export type TagFilter = { mode: 'any' | 'all' | 'untagged'; ids: number[] }
export const noTagFilter: TagFilter = { mode: 'any', ids: [] }
export const filteringTags = (filter: TagFilter) => filter.mode === 'untagged' || !!filter.ids.length

export const cleanTag = (name: string) => name.trim().replace(/^#+/, '').trim()
export const tagKey = (name: string) => cleanTag(name).normalize('NFKC').toLowerCase()
export const validTag = (name: string) =>
  !!name &&
  !name.startsWith('#') &&
  !/[\u0000-\u001f\u007f-\u009f]/.test(name) &&
  Array.from(name).length <= 100

// Keep the dictionary on the catalog, never on each card or in a search string.
const indexes = new WeakMap<
  readonly Tag[],
  { byId: Map<number, Tag>; byKey: Map<string, Tag>; live: Tag[] }
>()
const none: Tag[] = []
export function tagIndex(tags: readonly Tag[] = none) {
  let index = indexes.get(tags)
  if (!index) {
    const live = tags.filter((t) => !t.trashed)
    index = {
      byId: new Map(live.map((t) => [t.id, t])),
      byKey: new Map(live.map((t) => [tagKey(t.name), t])),
      live,
    }
    indexes.set(tags, index)
  }
  return index
}
export const activeTags = (tags?: readonly Tag[]) => tagIndex(tags).live
export function itemTags(item: Item, tags?: readonly Tag[]) {
  if (!item.tagIds?.length) return []
  const { byId } = tagIndex(tags)
  return item.tagIds.map((id) => byId.get(id)).filter((t): t is Tag => !!t)
}

export function tagQuery(name: string) {
  return '#' + (/[\s"\\]/.test(name) ? JSON.stringify(name) : name)
}

// A tag starts at a word boundary. URL fragments, C# and body text are not tags.
// A quoted name may contain spaces, backslashes and quotes.
const tagToken = /(^|\s)#("(?:\\.|[^"\\])*"(?=\s|$)|[^"\s]\S*)(?=\s|$)/gu
export function parseTagQuery(query: string, tags?: readonly Tag[]) {
  const ids = new Set<number>()
  let missing = false
  if (!tags || !query.includes('#')) return { text: query.trim(), ids: [], missing }
  const { byKey } = tagIndex(tags)
  const text = query.replace(tagToken, (_, gap, token: string) => {
    let name = token
    if (token.startsWith('"')) {
      try {
        name = JSON.parse(token)
      } catch {
        missing = true
        return gap
      }
    }
    const tag = byKey.get(tagKey(name))
    if (tag) ids.add(tag.id)
    else missing = true
    return gap
  })
  return { text: text.trim().replace(/\s+/gu, ' '), ids: [...ids], missing }
}

// Use the normalized catalog keys rather than rebuilding every label as the
// user types. A prefix wins over a match in the middle of another word.
export function findTags(tags: readonly Tag[], name: string, limit: number, exclude?: ReadonlySet<number>) {
  const { byKey } = tagIndex(tags)
  const key = tagKey(name)
  const exact = byKey.get(key)
  const hits: Tag[] = exact && !exclude?.has(exact.id) ? [exact] : []
  const partial: Tag[] = []
  for (const [label, tag] of byKey) {
    if (hits.length >= limit) break
    if (tag === exact || exclude?.has(tag.id)) continue
    if (label.startsWith(key)) hits.push(tag)
    else if (partial.length < limit && label.includes(key)) partial.push(tag)
  }
  return hits.concat(partial.slice(0, limit - hits.length))
}

export function suggestTagQuery(query: string, tags?: readonly Tag[]) {
  if (!tags?.length || !query.includes('#')) return []
  const tail = /(?:^|\s)#(?:"((?:\\.|[^"\\])*)|([^"\s]*))$/u.exec(query)
  if (!tail) return []
  const name = tail[1]?.replace(/\\(.)/gu, '$1') ?? tail[2]
  const prefix = query.slice(0, tail.index + (tail[0].startsWith('#') ? 0 : 1))
  const used = new Set(parseTagQuery(prefix, tags).ids)
  return findTags(tags, name, 8, used).map((tag) => ({ tag, query: prefix + tagQuery(tag.name) + ' ' }))
}

export function matchTags(filter: TagFilter, tags?: readonly Tag[]) {
  const { byId } = tagIndex(tags)
  const wanted = new Set(filter.ids)
  if (filter.mode === 'untagged') return (i: Item) => !i.tagIds?.some((id) => byId.has(id))
  if (!wanted.size) return () => true
  if (filter.mode === 'all')
    return (i: Item) => !!i.tagIds && filter.ids.every((id) => i.tagIds!.includes(id) && byId.has(id))
  return (i: Item) => !!i.tagIds?.some((id) => wanted.has(id) && byId.has(id))
}

export function filterByTagQuery(
  items: Item[],
  query: string,
  lib: Pick<Library, 'tags' | 'folders'>,
  bodies?: BodyHits,
  images?: ImageTexts
) {
  const { text, missing, ids } = parseTagQuery(query, lib.tags)
  if (missing) return []
  const matches = ids.length ? items.filter(matchTags({ mode: 'all', ids }, lib.tags)) : items
  return text ? filterItems(matches, text, lib.folders, bodies, images) : matches
}

export function countTags(items: readonly Item[], tags?: readonly Tag[]) {
  const { byId } = tagIndex(tags)
  const counts = new Map<number, number>()
  for (const item of items) {
    if (!item.tagIds) continue
    for (const id of item.tagIds) if (byId.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

export function affectedItems(items: readonly Item[], value: TagChoice, remove: boolean) {
  if (!remove && value.names.length) return items.length
  if (!value.ids.length) return 0
  let count = 0
  for (const item of items) {
    if (value.ids.some((id) => !!item.tagIds?.includes(id) === remove)) count++
  }
  return count
}
