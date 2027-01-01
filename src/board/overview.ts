import type { BoardInfo, Library } from '../model'
import { buildDirections } from './directions/projection.ts'
import type { BoardFile } from './document'
import { boardItems } from './images.ts'
import type { BoardPosition } from './linkTypes'
import { blockTitle, validDestination } from './links.ts'
import { bounds, type Block, type Scene } from './scene.ts'

export const overviewLimits = { boards: 24, depth: 4, nodes: 3600, edges: 6000, bytes: 16 * 1024 * 1024 }

export type OverviewBoard = BoardInfo & { scene: Scene; depth: number }
export type Overview = {
  maps: OverviewBoard[]
  loading: boolean
  limited: boolean
  missing: number
  total: number
  done: number
}

export const emptyOverview: Overview = {
  maps: [],
  loading: true,
  limited: false,
  missing: 0,
  total: 0,
  done: 0,
}

// Fetch one scene at a time. Follow only links retained by the projection.
// A repeat reference to a board, even via another anchor, costs no extra read.
export async function* expandBoards(
  root: BoardFile,
  lib: Library,
  position: BoardPosition,
  read: (id: number, signal: AbortSignal) => Promise<BoardFile>,
  signal: AbortSignal,
  limits = overviewLimits
): AsyncGenerator<Overview> {
  const boards = new Map(lib.boards?.map((b) => [b.id, b]))
  const pending = [{ id: root.id, depth: 0 }]
  const seen = new Set([root.id])
  const plan = position.options.progress && lib.plans.find((p) => p.id === position.options.plan)
  const steps = plan
    ? new Map(lib.steps.filter((step) => step.plan === plan.id).map((step) => [step.item, !!step.done]))
    : undefined
  const materials = new Map<number, boolean>()
  let count = 0,
    edges = 0,
    bytes = 0
  let state = emptyOverview
  while (pending.length && !signal.aborted) {
    const { id, depth } = pending.shift()!
    const board = boards.get(id)
    let file: BoardFile
    try {
      if (id === root.id) file = root
      else {
        if (!board) throw Error()
        file = await read(id, signal)
        if (signal.aborted) return
        validDestination(board, file)
        if (board.version !== file.version) throw Error()
      }
    } catch {
      if (signal.aborted) return
      state = { ...state, missing: state.missing + 1 }
      continue
    }
    bytes += new Blob([JSON.stringify(file.scene)]).size
    if (bytes > limits.bytes) {
      state = { ...state, limited: true }
      break
    }
    const items = boardItems(file.scene.nodes, lib.items)
    const direction =
      depth && position.direction && file.scene.pins?.some((p) => p.tag === position.direction)
        ? buildDirections(file.scene, items, lib.tags).find((d) => d.tag.id === position.direction)
        : undefined
    const scene = direction?.scene ?? file.scene
    count += scene.nodes.length
    edges += scene.edges.length
    if (count > limits.nodes || edges > limits.edges) {
      state = { ...state, limited: true }
      break
    }
    const nodes: Block[] = []
    for (const b of scene.nodes) {
      const title = blockTitle(b, items, boards)
      if (!title) continue
      const node = { ...b, text: title.slice(0, 200) }
      if (node.item) {
        node.done = steps ? steps.get(node.item) : !!node.done
        // Without a shared plan each board keeps its own mark. A shared
        // lesson is complete overall only where all its marks agree.
        if (node.done !== undefined) materials.set(node.item, node.done && (materials.get(node.item) ?? true))
      }
      nodes.push(node)
      const target = b.link?.board
      if (!target || seen.has(target)) continue
      if (depth >= limits.depth || seen.size >= limits.boards) {
        state = { ...state, limited: true }
        continue
      }
      seen.add(target)
      pending.push({ id: target, depth: depth + 1 })
    }
    const kept = new Set(nodes.map((n) => n.id))
    const projected = { nodes, edges: scene.edges.filter((w) => kept.has(w.from) && kept.has(w.to)) }
    const map: OverviewBoard = {
      id,
      scope: file.scope,
      name: file.name,
      version: file.version,
      depth,
      scene: projected,
    }
    state = {
      ...state,
      maps: [...state.maps, map],
      total: materials.size,
      done: [...materials.values()].filter(Boolean).length,
    }
    yield state
  }
  if (!signal.aborted) yield { ...state, loading: false }
}

// Every stored direction survives, including cycles, reciprocal links and
// same-depth links. Multiple source blocks share a drawn lane, not a new edge
// in either document. Their stable source anchors remain available to the list.
export function overviewConnections(maps: OverviewBoard[]) {
  const boards = new Map(maps.map((board) => [board.id, board]))
  const pairs = new Map<
    string,
    { id: string; source: OverviewBoard; target: OverviewBoard; nodes: Block[] }
  >()
  for (const source of maps) {
    for (const node of source.scene.nodes) {
      const target = node.link && boards.get(node.link.board)
      if (!target) continue
      const id = source.id + '-' + target.id
      const pair = pairs.get(id)
      if (pair) pair.nodes.push(node)
      else pairs.set(id, { id, source, target, nodes: [node] })
    }
  }
  return [...pairs.values()]
}

const selfRouteOffset = 48

// Self-links need an explicit outside lane: a same-side Bezier otherwise
// collapses to the node boundary when the endpoint coordinates share an axis.
export function overviewRoute(
  from: ReturnType<typeof overviewLayout>[number],
  to: ReturnType<typeof overviewLayout>[number],
  compact = false
) {
  const self = from.board.id === to.board.id
  const forward = compact ? to.y >= from.y : to.x > from.x || (to.x === from.x && to.y >= from.y)
  return {
    type: self ? ('smoothstep' as const) : ('default' as const),
    sourceHandle: forward ? 'forward-out' : 'back-out',
    targetHandle: self ? 'back-in' : forward ? 'forward-in' : 'back-in',
    pathOptions: self ? { offset: selfRouteOffset, borderRadius: 12 } : undefined,
  }
}

// Fit the actual outside self-link lane, not just the board rectangles. Other
// routes run between boards; normal viewport padding covers handles and strokes.
export function overviewBounds(groups: ReturnType<typeof overviewLayout>, compact = false) {
  if (!groups.length) return { x: 0, y: 0, width: 1, height: 1 }
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const group of groups) {
    const self = group.board.scene.nodes.some((node) => node.link?.board === group.board.id)
    x = Math.min(x, group.x)
    y = Math.min(y, group.y)
    right = Math.max(right, group.x + group.width + (self && !compact ? selfRouteOffset : 0))
    bottom = Math.max(bottom, group.y + group.height + (self && compact ? selfRouteOffset : 0))
  }
  return { x, y, width: right - x, height: bottom - y }
}

// Keep all source coordinates intact. Boards occupy columns by link depth,
// leaving a clear lane for the cross-board connections.
export function overviewLayout(maps: OverviewBoard[], compact = false) {
  const groups = maps.map((board) => {
    const box = bounds(board.scene.nodes, 42)
    return { board, box, width: Math.max(332, box.width), height: Math.max(188, box.height + 68) }
  })
  const placed = []
  if (compact) {
    let y = 0
    for (const group of groups) {
      placed.push({ ...group, x: -group.width / 2, y })
      y += group.height + 96
    }
    return placed
  }
  let x = 0
  for (let depth = 0; depth <= overviewLimits.depth; depth++) {
    const column = groups.filter((g) => g.board.depth === depth)
    if (!column.length) continue
    const width = Math.max(...column.map((g) => g.width))
    const height = column.reduce((sum, g) => sum + g.height + 80, 0) - 80
    let y = -height / 2
    for (const group of column) {
      placed.push({ ...group, x: x + (width - group.width) / 2, y })
      y += group.height + 80
    }
    x += width + 160
  }
  return placed
}
