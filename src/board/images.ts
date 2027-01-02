import type { Api } from '../api'
import { coverRatio, imageOnly } from '../imageMetrics.ts'
import { source, type Item } from '../model.ts'
import { round, type Block, type Scene } from './scene.ts'

export type ImageBackground = 'white' | 'black'

// Cards never used the drawing palette. Reuse its saved tones so older
// versions can still read the board, but keep the photo colors theme-independent.
export function imageBackground(block: Block): ImageBackground | undefined {
  if (block.kind !== 'card') return
  if (block.tone === 'paper') return 'white'
  if (block.tone === 'ink') return 'black'
}

export function isBoardPhoto(block: Block, items: ReadonlyMap<number, Item>) {
  const item = block.kind === 'card' && block.item ? items.get(block.item) : undefined
  return !!item && !item.trashed && item.kind === 'image' && !!item.cover
}

export function setImageBackground(
  scene: Scene,
  ids: ReadonlySet<string>,
  items: ReadonlyMap<number, Item>,
  color?: ImageBackground
): Scene {
  let nodes: Block[] | undefined
  for (const [index, node] of scene.nodes.entries()) {
    if (!ids.has(node.id) || !isBoardPhoto(node, items) || imageBackground(node) === color) continue
    nodes ??= scene.nodes.slice()
    const changed = { ...node }
    if (color) changed.tone = color === 'white' ? 'paper' : 'ink'
    else delete changed.tone
    nodes[index] = changed
  }
  return nodes ? { nodes, edges: scene.edges } : scene
}

export function boardItemIds(nodes: Block[]) {
  const ids = new Set<number>()
  for (const n of nodes) if (n.kind === 'card' && n.item !== undefined) ids.add(n.item)
  return ids
}

// Index just the cards on this board or in the current selection.
export function boardItems(nodes: Block[] | ReadonlySet<number>, items: Item[]) {
  const wanted = Array.isArray(nodes) ? boardItemIds(nodes) : nodes
  const found = new Map<number, Item>()
  for (let i = 0; i < items.length && found.size < wanted.size; i++) {
    const item = items[i]
    if (wanted.has(item.id)) found.set(item.id, item)
  }
  return found
}

// Keep the same space for a caption in the layout, the resizer and the PNG.
// The filename is still available in the picker and in the card's details.
export function boardCaption(item: Item) {
  if (imageOnly(item)) return { photo: true, title: '', detail: '', height: 0 }
  if (item.kind !== 'image' || !item.cover || item.trashed)
    return { photo: false, title: item.title, detail: source(item), height: 66 }
  const title = item.title.trim() === item.filename.trim() ? '' : item.title.trim()
  const detail = item.body.trim() || item.description.trim() || item.url
  return { photo: true, title, detail, height: title && detail ? 50 : 30 }
}

// A near-constant area keeps mixed portrait and landscape selections balanced.
export function imageSize(ratio: number, caption: number) {
  const w = Math.min(340, 340 * ratio, 248 * Math.sqrt(ratio))
  return { w: Math.max(1, round(w)), h: Math.max(1, round(w / ratio)) + caption }
}

// Canvas insertions and placements from search share the same bounded
// thumbnail queue, aspect ratios and caption height.
export async function cardSizes(
  api: Api,
  covers: number[],
  current: (id: number) => Item | undefined,
  active: () => boolean
) {
  const sizes = new Map<number, ReturnType<typeof imageSize>>()
  let index = 0
  async function measure() {
    while (active() && index < covers.length) {
      const id = covers[index++]
      const item = current(id)
      if (!item || item.trashed) continue
      const ratio = await coverRatio(api, item.cover)
      if (ratio) sizes.set(id, imageSize(ratio, boardCaption(item).height))
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, covers.length) }, measure))
  return sizes
}

export function fitImage(w: number, h: number, ratio: number) {
  const width = Math.min(w, h * ratio)
  return { w: width, h: width / ratio }
}
