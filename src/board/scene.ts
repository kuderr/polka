import { tr } from '../i18n.ts'
import { getStroke } from 'perfect-freehand'

export type Shape = 'rect' | 'ellipse' | 'diamond'
export type Kind = 'card' | 'note' | 'text' | 'ink' | Shape
export type Tool = 'select' | 'pan' | 'connect' | 'erase' | 'ink' | 'note' | 'text' | Shape
export type Tone =
  'ink' | 'paper' | 'yellow' | 'rose' | 'mint' | 'blue' | 'lilac' | 'orange' | 'red' | 'green' | 'violet'
export type Side = 'l' | 't' | 'r' | 'b'
export type Point = { x: number; y: number }
export type Pair = [number, number]
export type Pin = { tag: number; color?: string }
export type BoardLink = { board: number; node?: string }
export type Block = Point & {
  id: string
  kind: Kind
  tagIds?: number[]
  common?: boolean
  link?: BoardLink
  w: number
  h: number
  item?: number
  done?: boolean
  text?: string
  tone?: Tone
  weight?: number
  points?: Pair[]
}
export type Wire = {
  id: string
  tagIds?: number[]
  from: string
  to: string
  start: Side
  end: Side
  text?: string
  tone?: Tone
  dashed?: boolean
  plain?: boolean
}
export type Scene = { nodes: Block[]; edges: Wire[]; pins?: Pin[] }
export type Frame = { x: number; y: number; width: number; height: number }
export const emptyScene = (): Scene => ({ nodes: [], edges: [] })
export const uid = () => {
  const data = crypto.getRandomValues(new Uint32Array(3))
  return 'p' + Array.from(data, (n) => n.toString(36)).join('-')
}
export const round = (n: number) => Math.round(n * 10) / 10
export const toneNames: Record<Tone, string> = {
  get ink() {
    return tr('Графит')
  },
  get paper() {
    return tr('Бумага')
  },
  get yellow() {
    return tr('Лимон')
  },
  get rose() {
    return tr('Розовый')
  },
  get mint() {
    return tr('Мята')
  },
  get blue() {
    return tr('Небо')
  },
  get lilac() {
    return tr('Сирень')
  },
  get orange() {
    return tr('Оранжевый')
  },
  get red() {
    return tr('Коралловый')
  },
  get green() {
    return tr('Зелёный')
  },
  get violet() {
    return tr('Фиолетовый')
  },
}
export const fills: Tone[] = ['yellow', 'mint', 'blue', 'lilac', 'rose', 'paper']
export const pens: Tone[] = ['ink', 'green', 'orange', 'red', 'violet']
// Older boards could apply a fill to a pen stroke or a pen color to a sticky note.
// Resolve those pairs for display without rewriting the saved scene.
const counterpart: Record<Tone, Tone> = {
  ink: 'paper',
  paper: 'ink',
  blue: 'ink',
  green: 'mint',
  mint: 'green',
  orange: 'yellow',
  yellow: 'orange',
  red: 'rose',
  rose: 'red',
  violet: 'lilac',
  lilac: 'violet',
}
export const usesPen = (kind: Kind | 'wire') => kind === 'ink' || kind === 'text' || kind === 'wire'
export function toneFor(kind: Kind | 'wire', tone?: Tone): Tone {
  const pen = usesPen(kind)
  if (!tone || !Object.hasOwn(counterpart, tone)) return pen ? 'ink' : 'paper'
  return pen === pens.includes(tone) ? tone : counterpart[tone]
}
export function paintVariable(kind: Kind | 'wire', tone?: Tone) {
  const key = toneFor(kind, tone)
  if (kind === 'wire' && key === 'ink') return '--board-wire'
  if (kind === 'text' && key === 'ink') return '--foreground'
  return '--paint-' + key
}
export function selectionPaint(blocks: Block[], wires: Wire[]) {
  // Mixed selections use the pen palette regardless of selection order.
  const first =
    wires.at(0) ??
    blocks.find((b) => b.kind === 'text') ??
    blocks.find((b) => b.kind === 'ink') ??
    blocks.find((b) => b.kind !== 'card')
  if (!first) return
  const kind: Kind | 'wire' = 'kind' in first ? first.kind : 'wire'
  const tone = toneFor(kind, first.tone)
  // Highlight a swatch only when applying it preserves every visible color.
  const same =
    blocks.every((b) => b.kind === 'card' || toneFor(b.kind, tone) === toneFor(b.kind, b.tone)) &&
    wires.every((w) => toneFor('wire', w.tone) === tone)
  return { kind, tone: same ? tone : undefined }
}
export function recolor(scene: Scene, selection: Set<string>, tone: Tone): Scene {
  return {
    nodes: scene.nodes.map((n) =>
      selection.has(n.id) && n.kind !== 'card' ? { ...n, tone: toneFor(n.kind, tone) } : n
    ),
    edges: scene.edges.map((w) => (selection.has(w.id) ? { ...w, tone: toneFor('wire', tone) } : w)),
  }
}
export const isShape = (kind: Tool | Kind): kind is Shape =>
  kind === 'rect' || kind === 'ellipse' || kind === 'diamond'
export function bounds(nodes: Block[], pad = 0): Frame {
  if (!nodes.length) return { x: 0, y: 0, width: 1, height: 1 }
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity
  for (const n of nodes) {
    l = Math.min(l, n.x)
    r = Math.max(r, n.x + n.w)
    t = Math.min(t, n.y)
    b = Math.max(b, n.y + n.h)
  }
  return { x: l - pad, y: t - pad, width: r - l + pad * 2, height: b - t + pad * 2 }
}
export const center = (v: Block): Point => ({ x: v.x + v.w / 2, y: v.y + v.h / 2 })
export function sides(from: Block, to: Block): [Side, Side] {
  const a = center(from),
    b = center(to),
    x = b.x - a.x,
    y = b.y - a.y
  if (Math.abs(x) > Math.abs(y)) return x >= 0 ? ['r', 'l'] : ['l', 'r']
  return y >= 0 ? ['b', 't'] : ['t', 'b']
}
export function ports(b: Block, side: Side): Point {
  return {
    x: b.x + b.w * (side === 'r' ? 1 : side === 'l' ? 0 : 0.5),
    y: b.y + b.h * (side === 'b' ? 1 : side === 't' ? 0 : 0.5),
  }
}
export function makeBlock(kind: 'note' | 'text' | Shape, p: Point, tone: Tone): Block {
  const [w, h] =
    kind === 'note' ? [205, 166] : kind === 'text' ? [225, 56] : kind === 'diamond' ? [190, 156] : [218, 122]
  return { id: uid(), kind, x: round(p.x - w / 2), y: round(p.y - h / 2), w, h, tone, text: '' }
}
export function makeCards(
  scene: Scene,
  ids: number[],
  point: Point,
  sizes?: ReadonlyMap<number, { w: number; h: number }>,
  layout: 'right' | 'nearby' = 'right'
): Block[] {
  const existing = new Set(scene.nodes.filter((n) => n.kind === 'card').map((n) => n.item))
  const missing = [...new Set(ids)].filter((id) => !existing.has(id))
  if (!missing.length) return []
  const cols = Math.min(missing.length, 8, Math.ceil(Math.sqrt(missing.length * 1.35))),
    rows = Math.ceil(missing.length / cols)
  const widths = Array<number>(cols).fill(0),
    heights = Array<number>(rows).fill(0)
  const cells = missing.map((item, k) => {
    const col = k % cols,
      row = Math.floor(k / cols)
    const { w, h } = sizes?.get(item) ?? { w: 236, h: 202 }
    widths[col] = Math.max(widths[col], w)
    heights[row] = Math.max(heights[row], h)
    return { item, w, h, col, row }
  })
  function axis(lengths: number[], gap: number) {
    let end = -gap
    const centers = lengths.map((length) => {
      end += length + gap
      return end - length / 2
    })
    return { centers, end }
  }
  const nearby = layout === 'nearby'
  const x = axis(widths, nearby ? 24 : 100),
    y = axis(heights, nearby ? 24 : 77)
  const pack = { x: point.x - x.end / 2, y: point.y - y.end / 2, w: x.end, h: y.end }
  const hits = (p: Point, n: Block) =>
    (nearby || n.kind !== 'ink') &&
    p.x + pack.w > n.x - 20 &&
    p.x < n.x + n.w + 20 &&
    p.y + pack.h > n.y - 20 &&
    p.y < n.y + n.h + 20
  // In a small window a long row quickly shrinks to a strip. Keep an
  // unobstructed drop exact, otherwise try nearby aligned rows and columns.
  if (nearby && scene.nodes.some((n) => hits(pack, n))) {
    const distance = (p: Point) => (p.x - pack.x) ** 2 + (p.y - pack.y) ** 2
    const candidates = scene.nodes.flatMap((n) => [
      { x: n.x, y: n.y + n.h + 24 },
      { x: n.x + n.w + 24, y: n.y },
      { x: n.x, y: n.y - pack.h - 24 },
      { x: n.x - pack.w - 24, y: n.y },
    ])
    const free = candidates
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, 64)
      .find((p) => Math.abs(p.x) < 1e6 && Math.abs(p.y) < 1e6 && !scene.nodes.some((n) => hits(p, n)))
    if (free) Object.assign(pack, free)
  }
  // Also the fallback for a densely occupied neighborhood.
  for (let turn = 0; turn < scene.nodes.length + 1; turn++) {
    const occupied = scene.nodes.filter((n) => hits(pack, n))
    if (!occupied.length) break
    pack.x = Math.max(...occupied.map((n) => n.x + n.w)) + 100
  }
  return cells.map(({ item, w, h, col, row }) => ({
    id: uid(),
    kind: 'card',
    item,
    w,
    h,
    x: round(pack.x + x.centers[col] - w / 2),
    y: round(pack.y + y.centers[row] - h / 2),
  }))
}
export function inkBlock(points: Pair[], tone: Tone, weight: number): Block {
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity
  for (const [x, y] of points) {
    l = Math.min(l, x)
    r = Math.max(r, x)
    t = Math.min(t, y)
    b = Math.max(b, y)
  }
  const x = round(l - weight),
    y = round(t - weight)
  return {
    id: uid(),
    kind: 'ink',
    tone,
    weight,
    x,
    y,
    w: Math.max(1, round(r - l + 2 * weight)),
    h: Math.max(1, round(b - t + 2 * weight)),
    points: points.map((p) => [round(p[0] - x), round(p[1] - y)]),
  }
}
export function inkPath(points: Pair[], weight: number, finished = true) {
  if (!points.length) return ''
  const stroke = getStroke(points, {
    size: weight,
    thinning: 0.34,
    smoothing: 0.6,
    streamline: 0.42,
    last: finished,
  })
  if (stroke.length < 3) return ''
  const [a, b] = stroke
  const mid = (p: number[], q: number[]) => round((p[0] + q[0]) / 2) + ' ' + round((p[1] + q[1]) / 2)
  let d =
    'M' + round(a[0]) + ' ' + round(a[1]) + ' Q' + round(a[0]) + ' ' + round(a[1]) + ' ' + mid(a, b) + ' T'
  for (let k = 1; k < stroke.length; k++) d += ' ' + mid(stroke[k], stroke[(k + 1) % stroke.length])
  return d + ' Z'
}
export function without(scene: Scene, ids: Set<string>): Scene {
  return {
    nodes: scene.nodes.filter((n) => !ids.has(n.id)),
    edges: scene.edges.filter((w) => !ids.has(w.id) && !ids.has(w.from) && !ids.has(w.to)),
  }
}
export function duplicate(scene: Scene, ids: Set<string>) {
  const next = new Map<string, string>()
  const blocks = scene.nodes
    .filter((n) => ids.has(n.id) && n.kind !== 'card')
    .map((n) => {
      const id = uid()
      next.set(n.id, id)
      return { ...n, id, x: n.x + 32, y: n.y + 32 }
    })
  const copy = scene.edges
    .filter((w) => next.has(w.from) && next.has(w.to))
    .map((w) => ({ ...w, id: uid(), from: next.get(w.from)!, to: next.get(w.to)! }))
  return {
    scene: { nodes: scene.nodes.concat(blocks), edges: scene.edges.concat(copy) },
    created: new Set(next.values()),
  }
}
export function sceneLimit(scene: Scene) {
  if (scene.nodes.length > 3000 || scene.edges.length > 5000)
    return tr('Создай ещё одну доску для следующих материалов')
  let total = 0
  for (const n of scene.nodes) {
    total += n.points?.length || 0
    if (Math.abs(n.x) > 1e6 || Math.abs(n.y) > 1e6 || n.w > 16384 || n.h > 16384)
      return tr('Вынеси крупную схему на отдельную доску')
  }
  if (total > 200000) return tr('На этой доске много штрихов. Продолжи на новой доске.')
  return ''
}
