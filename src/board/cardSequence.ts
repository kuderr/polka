import type { Item, Tag } from '../model'
import { buildDirections } from './directions/projection.ts'
import { focusArea } from './focus.ts'
import { boardItemIds, boardItems } from './images.ts'
import type { BoardView } from './useBoardView'

export type BoardCardSequence = {
  key: string
  blocks: ReadonlyMap<number, string>
  items(items: Item[], tags?: Tag[]): Item[]
}

// Keep scene order, including off-screen blocks. Multiple selected cards
// form a smaller sequence only when opening one of those cards.
export function boardCardSequence(
  key: string,
  view: BoardView,
  cards: ReadonlyMap<number, Item>,
  selected: ReadonlySet<string>,
  target: string
): BoardCardSequence | undefined {
  const all = new Map<number, string>()
  const picked = new Map<number, string>()
  let found = false
  for (const block of view.visible().nodes) {
    if (block.kind !== 'card' || !block.item) continue
    const item = cards.get(block.item)
    if (!item || item.trashed) continue
    const opened = block.id === target
    if (opened) found = true
    if (opened || !all.has(item.id)) all.set(item.id, block.id)
    if (selected.has(block.id) && (opened || !picked.has(item.id))) picked.set(item.id, block.id)
  }
  if (!found) return
  const blocks = selected.has(target) && picked.size > 1 ? picked : all

  // Tag edits can change a direction without revising the board. Recheck
  // the current projection, keeping the original order and selection.
  const {
    scene,
    roots,
    options: { depth },
  } = view
  const direction = view.direction?.tag.id
  const ids = direction ? boardItemIds(scene.nodes) : new Set(blocks.keys())
  function items(catalog: Item[], tags?: Tag[]) {
    const live = boardItems(ids, catalog)
    let allowed: Set<string> | undefined
    if (direction) {
      const current = buildDirections(scene, live, tags).find((d) => d.tag.id === direction)
      if (!current) return []
      allowed = roots ? focusArea(current.scene, roots, depth).nodes : current.area.nodes
    }
    const result: Item[] = []
    for (const [id, node] of blocks) {
      const item = live.get(id)
      if (item && !item.trashed && (!allowed || allowed.has(node))) result.push(item)
    }
    return result
  }
  return { key, blocks, items }
}

export function boardCardOrigin(origin: Element | null, node?: string): HTMLElement | null {
  const area = origin?.closest('.work-area')
  if (!area) return null
  const block =
    node &&
    area.querySelector<HTMLElement>(
      '.react-flow__node[data-id="' + CSS.escape(node) + '"]:not(.outside-focus)'
    )
  return block || area.querySelector<HTMLElement>('.react-flow')
}
