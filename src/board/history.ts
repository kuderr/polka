import { tr } from '../i18n.ts'
import type { Block, Scene } from './scene.ts'
import type { BoardFile } from './document'

export type HistoryPoint = {
  version: number
  saved: number
  label: string
  reason: 'auto' | 'legacy' | 'delete' | 'restore' | 'agent' | 'named'
  nodes: number
  edges: number
}
export type Placement = { live?: string; skipped?: string[]; collision?: boolean }
export type Snapshot = {
  token: string
  scene?: Scene
  placements?: Record<string, Placement>
  changed: number[]
  limited: number[]
  trashed: number[]
}
export type HistoryAction =
  'name' | 'variant' | 'template' | 'restore' | 'block' | 'position' | 'text' | 'revive' | 'detach'

export function groups(points: HistoryPoint[]) {
  const result: HistoryPoint[][] = []
  const automatic = (p: HistoryPoint) => !p.label && (p.reason === 'auto' || p.reason === 'agent')
  for (const point of points) {
    const group = result.at(-1)
    if (
      group &&
      automatic(point) &&
      automatic(group[0]) &&
      Math.floor(group[0].saved / 300_000) === Math.floor(point.saved / 300_000)
    )
      group.push(point)
    else result.push([point])
  }
  return result
}

export function description(point: HistoryPoint) {
  if (point.label) return point.label
  if (point.reason === 'delete') return tr('До удаления')
  if (point.reason === 'restore') return tr('До восстановления')
  if (point.reason === 'agent') return 'MCP'
  return tr('Автосохранение')
}

export function moved(a: Block, b: Block) {
  return a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h
}

// A freshly saved client scene may omit default fields supplied by Rust.
// Compare only graph values. Rendering state, selection and camera stay local.
function value(v: unknown) {
  return JSON.stringify(v, (_k, field) => {
    if (field && typeof field === 'object' && !Array.isArray(field))
      return Object.fromEntries(
        Object.keys(field)
          .sort()
          .map((key) => [key, field[key]])
      )
    return field === '' || field === false || field === 0 || (Array.isArray(field) && !field.length)
      ? undefined
      : field
  })
}

export function compareBoard(file: BoardFile, point: Snapshot) {
  const scene = point.scene ?? file.scene
  const live = new Map(file.scene.nodes.map((n) => [n.id, n]))
  const removed = new Set<string>()
  const changed = new Set<string>()
  const shared = new Set<string>()
  const text = new Set(point.changed)
  const wires = new Map(file.scene.edges.map((w) => [w.id, w]))
  let connectors = 0
  if (point.scene) {
    for (const n of scene.nodes) {
      const match = point.placements?.[n.id]?.live
      const now = match && live.get(match)
      if (!now) removed.add(n.id)
      else {
        shared.add(now.id)
        if (value(n) !== value(now)) changed.add(n.id)
      }
    }
    for (const w of scene.edges) {
      if (value(wires.get(w.id)) !== value(w)) connectors++
      wires.delete(w.id)
    }
    connectors += wires.size
  }
  const added = point.scene ? live.size - shared.size : 0
  const order =
    !!point.scene &&
    (scene.nodes.some((n, i) => file.scene.nodes[i]?.id !== n.id) ||
      scene.edges.some((w, i) => file.scene.edges[i]?.id !== w.id) ||
      value(scene.pins) !== value(file.scene.pins))
  const different = !!(removed.size || changed.size || added || connectors || order)
  const summary = [
    removed.size && tr('Убрано · {count}', { count: removed.size }),
    added && tr('Добавлено · {count}', { count: added }),
    changed.size && tr('Изменено · {count}', { count: changed.size }),
    connectors && tr('Связи · {count}', { count: connectors }),
    text.size && tr('Текст карточек · {count}', { count: text.size }),
  ]
    .filter(Boolean)
    .join('   ')
  return {
    scene,
    live,
    text,
    removed,
    changed,
    different,
    summary: summary || (different ? tr('Изменились порядок или направления') : tr('Нет различий')),
  }
}

export type Comparison = ReturnType<typeof compareBoard>
