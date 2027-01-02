import { hasPreviewImage } from '../imageMetrics.ts'
import type { Item, Tag } from '../model'
import { buildDirections } from './directions/projection.ts'
import { focusArea } from './focus.ts'
import { boardItemIds, boardItems } from './images.ts'
import type { Block } from './scene'
import type { BoardView } from './useBoardView'

// Use the current Focus/direction projection, including off-screen blocks.
// A single picture is an entry point. Several selected pictures form a set.
export function boardPreview(
  nodes: readonly Block[],
  items: ReadonlyMap<number, Item>,
  selected: ReadonlySet<string>,
  target?: string
) {
  const all = new Map<number, string>()
  const picked = new Map<number, string>()
  let id: number | undefined
  for (const block of nodes) {
    if (block.kind !== 'card' || !block.item) continue
    const item = items.get(block.item)
    if (!item || !hasPreviewImage(item)) continue
    const focused = block.id === target
    if (focused || !all.has(item.id)) all.set(item.id, block.id)
    if (selected.has(block.id)) {
      if (focused || !picked.has(item.id)) picked.set(item.id, block.id)
      if (!target) id ??= item.id
    }
    if (focused) id = item.id
  }
  if (!id) return
  return { id, blocks: picked.size > 1 && (!target || selected.has(target)) ? picked : all }
}

// Tag edits in another client can change a direction without revising
// the board. Reuse its projection rules and never widen the original set.
export function boardPreviewSource(key: string, blocks: ReadonlyMap<number, string>, view: BoardView) {
  const {
    scene,
    roots,
    options: { depth },
  } = view
  const direction = view.direction?.tag.id
  const ids = direction ? boardItemIds(scene.nodes) : new Set(blocks.keys())
  function photos(items: Item[], tags?: Tag[]) {
    const live = boardItems(ids, items)
    let allowed: Set<string> | undefined
    if (direction) {
      const current = buildDirections(scene, live, tags).find((d) => d.tag.id === direction)
      if (!current) return []
      allowed = roots ? focusArea(current.scene, roots, depth).nodes : current.area.nodes
    }
    const images: Item[] = []
    for (const [id, node] of blocks) {
      const item = live.get(id)
      if (item && hasPreviewImage(item) && (!allowed || allowed.has(node))) images.push(item)
    }
    return images
  }
  return { key, blocks, photos }
}
export type BoardPreviewSource = ReturnType<typeof boardPreviewSource>
