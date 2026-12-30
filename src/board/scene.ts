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
export type Block = Point & {
  id: string
  kind: Kind
  w: number
  h: number
  item?: number
  text?: string
  tone?: Tone
  weight?: number
  points?: Pair[]
}
export type Wire = {
  id: string
  from: string
  to: string
  start: Side
  end: Side
  text?: string
  tone?: Tone
  dashed?: boolean
  plain?: boolean
}
export type Scene = { nodes: Block[]; edges: Wire[] }
export type Frame = { x: number; y: number; width: number; height: number }
export const emptyScene = (): Scene => ({ nodes: [], edges: [] })
export const uid = () => {
  const data = crypto.getRandomValues(new Uint32Array(3))
  return 'p' + Array.from(data, (n) => n.toString(36)).join('-')
}
export const round = (n: number) => Math.round(n * 10) / 10
export const tones: Record<Tone, [string, string, string]> = {
  get ink(): [string, string, string] {
    return [tr('Графит'), '#59636a', '#d7dde0']
  },
  get paper(): [string, string, string] {
    return [tr('Бумага'), '#fffefd', '#465057']
  },
  get yellow(): [string, string, string] {
    return [tr('Лимон'), '#ffeca2', '#f7dc81']
  },
  get rose(): [string, string, string] {
    return [tr('Розовый'), '#ffd0d5', '#ffbdc5']
  },
  get mint(): [string, string, string] {
    return [tr('Мята'), '#bcead3', '#a0e3c2']
  },
  get blue(): [string, string, string] {
    return [tr('Небо'), '#c5defe', '#a6ccfd']
  },
  get lilac(): [string, string, string] {
    return [tr('Сирень'), '#dfd1fe', '#d7bffa']
  },
  get orange(): [string, string, string] {
    return [tr('Оранжевый'), '#da7525', '#f6a855']
  },
  get red(): [string, string, string] {
    return [tr('Коралловый'), '#dc5858', '#ff8381']
  },
  get green(): [string, string, string] {
    return [tr('Зелёный'), '#289666', '#57bf90']
  },
  get violet(): [string, string, string] {
    return [tr('Фиолетовый'), '#8160df', '#b194ff']
  },
}
export const fills: Tone[] = ['yellow', 'mint', 'blue', 'lilac', 'rose', 'paper']
export const pens: Tone[] = ['ink', 'green', 'orange', 'red', 'violet']
export const strokeColor = (tone?: Tone) => (!tone || tone === 'ink' ? '#879398' : tones[tone][1])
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
export function makeCards(scene: Scene, ids: number[], point: Point): Block[] {
  const existing = new Set(scene.nodes.filter((n) => n.kind === 'card').map((n) => n.item))
  const missing = [...new Set(ids)].filter((id) => !existing.has(id))
  if (!missing.length) return []
  const cols = Math.min(8, Math.ceil(Math.sqrt(missing.length * 1.35))),
    rows = Math.ceil(missing.length / cols)
  const w = 236,
    h = 202,
    dx = w + 100,
    dy = h + 77
  const pack = {
    x: point.x - (cols * dx - 100) / 2,
    y: point.y - (rows * dy - 77) / 2,
    w: cols * dx - 100,
    h: rows * dy - 77,
  }
  if (missing.length === 1) {
    pack.x = point.x - w / 2
    pack.w = w
  }
  // Find the nearest free area to the right of the visible centre.
  for (let turn = 0; turn < scene.nodes.length + 1; turn++) {
    const hits = scene.nodes.filter(
      (n) =>
        n.kind !== 'ink' &&
        pack.x + pack.w > n.x - 20 &&
        pack.x < n.x + n.w + 20 &&
        pack.y + pack.h > n.y - 20 &&
        pack.y < n.y + n.h + 20
    )
    if (!hits.length) break
    pack.x = Math.max(...hits.map((n) => n.x + n.w)) + 100
  }
  return missing.map((item, k) => ({
    id: uid(),
    kind: 'card',
    item,
    w,
    h,
    x: round(pack.x + (k % cols) * dx),
    y: round(pack.y + Math.floor(k / cols) * dy),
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
