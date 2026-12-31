import type { Item } from '../../model.ts'
import { toneFor, type Block, type Pin, type Scene, type Tone, type Wire } from '../scene.ts'

export const maxDirections = 128

export function directionLimit(scene: Scene) {
  const full = (object: Block | Wire) => (object.tagIds?.length ?? 0) > maxDirections
  return (scene.pins?.length ?? 0) > maxDirections || scene.nodes.some(full) || scene.edges.some(full)
}

type Assignment = 'automatic' | 'common' | { tag: number; checked: boolean }

// Assignment is local to the board. Changing one checkbox on a mixed
// selection leaves the other pins, including unpinned bindings, intact.
export function assign(scene: Scene, selection: ReadonlySet<string>, action: Assignment): Scene {
  let changed = false
  function edit<T extends Block | Wire>(object: T): T {
    if (!selection.has(object.id)) return object
    const node = 'kind' in object
    const next = { ...object }
    if (action === 'common') {
      if (!node || object.common) return object
      if ('kind' in next) next.common = true
      delete next.tagIds
    } else {
      if (action === 'automatic') {
        if (!object.tagIds?.length && !(node && object.common)) return object
        delete next.tagIds
      } else {
        const ids = object.tagIds ?? []
        if (ids.includes(action.tag) === action.checked) return object
        next.tagIds = action.checked ? [...ids, action.tag] : ids.filter((id) => id !== action.tag)
        if (!next.tagIds.length) delete next.tagIds
      }
      if ('kind' in next) delete next.common
    }
    changed = true
    return next
  }
  const nodes = scene.nodes.map(edit)
  const edges = scene.edges.map(edit)
  return changed ? { ...scene, nodes, edges } : scene
}

export type ColorGroup = {
  tone: Tone
  edges: Wire[]
  materials: Set<number>
  shared: number[]
  assigned: number
}

// Work from the displayed pen color, including legacy fill tones. Crossing
// paths count as shared only when they reach the same live material.
export function colorGroups(scene: Scene, items: ReadonlyMap<number, Item>) {
  const groups = new Map<Tone, ColorGroup>()
  const material = new Map<string, number>()
  const counts = new Map<number, number>()
  for (const n of scene.nodes) {
    if (n.kind !== 'card' || !n.item) continue
    const item = items.get(n.item)
    if (item && !item.trashed) material.set(n.id, item.id)
  }
  for (const edge of scene.edges) {
    const tone = toneFor('wire', edge.tone)
    if (tone === 'ink') continue
    let row = groups.get(tone)
    if (!row) {
      row = { tone, edges: [], materials: new Set(), shared: [], assigned: 0 }
      groups.set(tone, row)
    }
    row.edges.push(edge)
    if (edge.tagIds?.length) row.assigned++
    for (const endpoint of [edge.from, edge.to]) {
      const id = material.get(endpoint)
      if (!id || row.materials.has(id)) continue
      row.materials.add(id)
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  for (const row of groups.values()) row.shared = [...row.materials].filter((id) => counts.get(id)! > 1)
  return [...groups.values()]
}

export function assignColors(scene: Scene, choices: ReadonlyMap<Tone, Pin>): Scene {
  if (!choices.size) return scene
  const pins = scene.pins?.slice() ?? []
  const pinned = new Set(pins.map((pin) => pin.tag))
  let changed = false
  const edges = scene.edges.map((w) => {
    const pin = choices.get(toneFor('wire', w.tone))
    if (!pin) return w
    if (!pinned.has(pin.tag)) {
      pins.push(pin)
      pinned.add(pin.tag)
      changed = true
    }
    if (w.tagIds?.includes(pin.tag)) return w
    changed = true
    return { ...w, tagIds: [...(w.tagIds ?? []), pin.tag] }
  })
  return changed ? { ...scene, edges, pins } : scene
}

// Multiple colors can map to one tag. Only send additions confirmed in
// the preview. Concurrent changes to other tags must remain untouched.
export function materialChanges(
  groups: ColorGroup[],
  choices: ReadonlyMap<Tone, Pin>,
  items: ReadonlyMap<number, Item>
) {
  const changes = new Map<number, Set<number>>()
  for (const group of groups) {
    const pin = choices.get(group.tone)
    if (!pin) continue
    for (const id of group.materials) {
      const item = items.get(id)
      if (!item || item.trashed || item.tagIds?.includes(pin.tag)) continue
      const changed = changes.get(pin.tag) ?? new Set<number>()
      changed.add(id)
      changes.set(pin.tag, changed)
    }
  }
  return changes
}

// Each material may be shared by several color groups. Check the combined
// additions, including any old bindings retained for tags in the trash,
// before creating tags or sending the first group to the library.
export function materialImpact(
  changes: ReadonlyMap<number, ReadonlySet<number>>,
  items: ReadonlyMap<number, Item>
) {
  const totals = new Map<number, number>()
  let over = false
  for (const ids of changes.values())
    for (const id of ids) {
      const count = (totals.get(id) ?? items.get(id)?.tagIds?.length ?? 0) + 1
      totals.set(id, count)
      if (count > 128) over = true
    }
  return { count: totals.size, over }
}

// Two proposed names may resolve to the same ID in a concurrent rename.
// The server expects each tag and each (tag, material) pair only once.
export function assignmentGroups(
  changes: ReadonlyMap<number, ReadonlySet<number>>,
  resolved: ReadonlyMap<number, number>
) {
  const groups = new Map<number, Set<number>>()
  for (const [proposed, ids] of changes) {
    const tag = resolved.get(proposed) ?? proposed
    const materials = groups.get(tag) ?? new Set<number>()
    for (const id of ids) materials.add(id)
    if (materials.size) groups.set(tag, materials)
  }
  return [...groups].map(([tag_id, ids]) => ({ tag_id, ids: [...ids] }))
}
