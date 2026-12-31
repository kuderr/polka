import type { Item, Tag } from '../../model.ts'
import { tagIndex } from '../../tags.ts'
import type { Block, Pin, Scene, Wire } from '../scene.ts'

export type Direction = {
  tag: Tag
  color: string
  scene: Scene
  area: { nodes: Set<string>; edges: Set<string> }
}

// React Flow only packs nodes and edges. An omitted pin list means that the
// edit doesn't concern pins. An explicit [] clears the last one.
export function retainPins(scene: Scene, previous: Scene): Scene {
  if (scene.pins?.length) return scene
  if (!scene.pins && previous.pins?.length) return { ...scene, pins: previous.pins }
  if (!scene.pins) return scene
  const { pins: _pins, ...rest } = scene
  return rest
}

const fallback = ['#147d52', '#7655da', '#b3530e', '#3179b4', '#bf3d49', '#0d8893', '#9061a5', '#86732c']
export function directionColor(tag: Tag, pin?: Pin) {
  return pin?.color || tag.color || fallback[(tag.id - 1) % fallback.length]
}

// Only the projected scene goes to focusArea. The original, including every
// other branch, remains the edit history, export and autosave source.
export function buildDirections(
  scene: Scene,
  items: ReadonlyMap<number, Item>,
  tags?: readonly Tag[]
): Direction[] {
  if (!scene.pins?.length || !tags?.length) return []
  const live = tagIndex(tags).byId
  const byTag = new Map<number, Direction>()
  for (const pin of scene.pins) {
    const tag = live.get(pin.tag)
    if (!tag || byTag.has(pin.tag)) continue
    byTag.set(tag.id, {
      tag,
      color: directionColor(tag, pin),
      area: { nodes: new Set(), edges: new Set() },
      scene: { nodes: [], edges: [] },
    })
  }
  const directions = [...byTag.values()]
  if (!directions.length) return directions
  const links = new Map<string, string | null>()
  const local = (id: number) => live.has(id)
  for (const n of scene.nodes) {
    if (n.common) {
      for (const d of directions) d.area.nodes.add(n.id)
      continue
    }
    const explicit = n.tagIds?.some(local)
    const item = n.kind === 'card' && n.item ? items.get(n.item) : undefined
    const ids = explicit ? n.tagIds : item && !item.trashed ? item.tagIds : undefined
    if (ids) for (const id of ids) byTag.get(id)?.area.nodes.add(n.id)
    if (!explicit && n.kind === 'note' && !n.link) links.set(n.id, null)
  }

  // A sticky note is explanatory only if it has exactly one distinct
  // neighbor. Parallel wires are allowed. Never walk a chain of notes.
  const attach = (note: string, anchor: string) => {
    const current = links.get(note)
    if (current === null) links.set(note, anchor)
    else if (current !== undefined && current !== anchor) links.delete(note)
  }
  const implicit: Wire[] = []
  const assigned: Wire[] = []
  for (const w of scene.edges) {
    attach(w.from, w.to)
    attach(w.to, w.from)
    if (w.tagIds?.some(local)) assigned.push(w)
    else implicit.push(w)
  }
  for (const { from, to } of implicit) {
    const first = links.get(from) === to
    const second = links.get(to) === from
    if (!first && !second) continue
    for (const { area } of directions) {
      if (first && area.nodes.has(to)) area.nodes.add(from)
      if (second && area.nodes.has(from)) area.nodes.add(to)
    }
  }
  for (const { area } of directions) {
    for (const w of implicit) if (area.nodes.has(w.from) && area.nodes.has(w.to)) area.edges.add(w.id)
  }
  // An explicit wire wins even when an endpoint has different material
  // tags. Those endpoints must not pull in their other wires or notes.
  for (const w of assigned)
    for (const id of w.tagIds!) {
      const area = byTag.get(id)?.area
      if (!area) continue
      area.edges.add(w.id)
      area.nodes.add(w.from)
      area.nodes.add(w.to)
    }

  for (const d of directions) {
    if (d.area.nodes.size) d.scene.nodes = scene.nodes.filter((n) => d.area.nodes.has(n.id))
    if (d.area.edges.size) d.scene.edges = scene.edges.filter((w) => d.area.edges.has(w.id))
  }
  return directions
}

export function memberships(directions: Direction[]) {
  const members = new Map<string, Direction[]>()
  for (const d of directions)
    for (const id of d.area.nodes) {
      const list = members.get(id)
      if (list) list.push(d)
      else members.set(id, [d])
    }
  return members
}

// A library material counts once, including when several paths reach it.
// A chosen study list only counts steps that are actually in that list.
export function countMaterials(
  nodes: Block[],
  items: ReadonlyMap<number, Item>,
  isDone?: (block: Block) => boolean | undefined
) {
  const seen = new Set<number>()
  let done = 0
  for (const block of nodes) {
    if (block.kind !== 'card' || !block.item || seen.has(block.item)) continue
    const item = items.get(block.item)
    if (!item || item.trashed) continue
    const marked = isDone?.(block)
    if (isDone && marked === undefined) continue
    if (marked) done++
    seen.add(block.item)
  }
  return { done, total: seen.size }
}
