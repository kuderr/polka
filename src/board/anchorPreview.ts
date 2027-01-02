import type { Item } from '../model'
import type { anchorOptions } from './links'
import { bounds, ports, type Scene } from './scene.ts'

type Entry = ReturnType<typeof anchorOptions>[number]
export const anchorImageLimit = 12

// Two geometry paths regardless of graph size; photos are a separately bounded
// layer of existing 780×620 covers. No raster or cross-library image cache.
export function anchorSketch(scene: Scene, entries: Entry[]) {
  if (!entries.length) return
  const nodes = entries.map((entry) => entry.block)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const frame = bounds(nodes, 32)
  const wires = scene.edges
    .map((w) => {
      const from = byId.get(w.from),
        to = byId.get(w.to)
      if (!from || !to) return ''
      const a = ports(from, w.start || 'r'),
        b = ports(to, w.end || 'l')
      return 'M' + a.x + ' ' + a.y + 'L' + b.x + ' ' + b.y
    })
    .join('')
  const boxes = nodes.map((n) => 'M' + n.x + ' ' + n.y + 'h' + n.w + 'v' + n.h + 'h-' + n.w + 'Z').join('')
  return { wires, boxes, viewBox: [frame.x, frame.y, frame.width, frame.height].join(' ') }
}

// Hit-test in scene coordinates without adding a DOM target for every block.
// The list remains the keyboard and assistive-technology equivalent.
export function anchorAt<T extends Pick<Entry, 'block'>>(entries: T[], x: number, y: number) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    const b = entry.block
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return entry
  }
}

export function anchorImages(entries: Entry[], items: ReadonlyMap<number, Item>, active = '') {
  const selected = entries.find((entry) => entry.block.id === active)
  const candidates = selected ? [selected, ...entries.filter((entry) => entry !== selected)] : entries
  const images: (Entry & { hash: string })[] = []
  for (const entry of candidates) {
    const item = entry.block.kind === 'card' && entry.block.item ? items.get(entry.block.item) : undefined
    if (!item || item.trashed || !/^[a-f0-9]{64}$/.test(item.cover)) continue
    images.push({ ...entry, hash: item.cover })
    if (images.length === anchorImageLimit) break
  }
  return images
}
