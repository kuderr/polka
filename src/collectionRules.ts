import type { Library, Place } from './model'
import { tagIndex, type TagFilter } from './tags.ts'

// The folder picker uses 0 for Inbox. Only -1 means no folder constraint.
export type CollectionRule = {
  folder: number
  includeSubfolders: boolean
  kind: string
  tags: TagFilter
  addedDays: number
}
export type Collection = CollectionRule & { id: number; version: number; name: string }
export const periods = [0, 1, 7, 30, 90]
export const materialKinds = ['', 'link', 'note', 'image', 'file']
export const collectionKey = (generation: string) => 'polka.collections.' + generation
export const collectionPlace = (generation: string, id: number): Place => ({
  type: 'collection',
  id,
  generation,
})

export function newRule(
  place: Place,
  kind: string,
  tags: TagFilter,
  includeSubfolders: boolean
): CollectionRule {
  return {
    folder: place.type === 'folder' ? place.id : place.type === 'inbox' ? 0 : -1,
    includeSubfolders,
    kind,
    tags,
    addedDays: 0,
  }
}

export function missingTarget(rule: CollectionRule, lib: Pick<Library, 'folders' | 'tags'>) {
  if (rule.folder > 0 && !lib.folders.some((f) => f.id === rule.folder)) return 'folder' as const
  if (rule.tags.ids.some((id) => !tagIndex(lib.tags).byId.has(id))) return 'tag' as const
}

export function materialFilter(rule: CollectionRule, zone: string, now: number) {
  const { tags, kind, addedDays, folder, includeSubfolders } = rule
  return {
    ...(folder >= 0 && { folder }),
    ...(folder > 0 && { include_subfolders: includeSubfolders }),
    ...(kind && { kind }),
    tag_ids: tags.ids,
    tag_mode: tags.mode === 'all' && !tags.ids.length ? 'any' : tags.mode,
    ...(addedDays && { added_days: addedDays, time_zone: zone, as_of_ms: now }),
  }
}

const positive = (id: number) => Number.isSafeInteger(id) && id > 0
const valid = (rule: Collection) =>
  rule &&
  Object.keys(rule).every((key) =>
    ['id', 'version', 'name', 'folder', 'includeSubfolders', 'kind', 'tags', 'addedDays'].includes(key)
  ) &&
  positive(rule.id) &&
  positive(rule.version) &&
  typeof rule.name === 'string' &&
  !!rule.name.trim() &&
  rule.name.length <= 90 &&
  Number.isSafeInteger(rule.folder) &&
  rule.folder >= -1 &&
  typeof rule.includeSubfolders === 'boolean' &&
  materialKinds.includes(rule.kind) &&
  periods.includes(rule.addedDays) &&
  ['any', 'all', 'untagged'].includes(rule.tags?.mode) &&
  Object.keys(rule.tags).every((key) => key === 'mode' || key === 'ids') &&
  Array.isArray(rule.tags.ids) &&
  rule.tags.ids.length <= 128 &&
  (rule.tags.mode !== 'untagged' || !rule.tags.ids.length) &&
  rule.tags.ids.every(positive) &&
  new Set(rule.tags.ids).size === rule.tags.ids.length

// A corrupt or newer record must not become an unconstrained rule. Refuse
// to overwrite the list if any entry cannot be understood.
export function readCollections(raw: string | null): Collection[] | undefined {
  if (raw === null) return []
  try {
    const rules = JSON.parse(raw)
    if (Array.isArray(rules) && rules.every(valid) && new Set(rules.map((r) => r.id)).size === rules.length)
      return rules
  } catch {}
}

export function changeCollections(
  rules: Collection[],
  previous: Collection | undefined,
  next: Collection | undefined
) {
  const current = rules.find((r) => r.id === (previous ?? next)?.id)
  if (current?.version !== previous?.version) return
  if (!next) return previous && rules.filter((r) => r.id !== previous.id)
  if (!valid(next) || next.version !== (previous?.version ?? 0) + 1) return
  if (!previous) return [...rules, next]
  if (previous.id === next.id) return rules.map((r) => (r.id === next.id ? next : r))
}
