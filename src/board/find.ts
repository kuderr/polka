import { alias, filterItems, type BodyHits, type Item, type Tag } from '../model.ts'
import { parseTagQuery } from '../tags.ts'
import { center, ports, type Block, type Point, type Scene } from './scene.ts'

export function findOnBoard(
  scene: Scene,
  items: ReadonlyMap<number, Item>,
  query: string,
  tags?: readonly Tag[],
  boardNames?: ReadonlyMap<number, string>,
  bodies?: BodyHits
): string[] {
  const { text, missing, ids } = parseTagQuery(query, tags)
  if (missing || (!text && !ids.length)) return []
  const words = alias(text).split(/\s+/).filter(Boolean)
  const tagged = (local?: number[], material?: number[]) =>
    ids.every((id) => local?.includes(id) || material?.includes(id))
  function matches(value?: string) {
    if (!words.length) return true
    if (!value) return false
    const lower = alias(value)
    return words.every((word) => lower.includes(word))
  }

  // Filter first, then use the shelf's bounded cache. A caller may have
  // supplied more cards than are on this board, including private drafts.
  const cards = new Set<Item>()
  const blocks = new Map<string, Block>()
  for (const node of scene.nodes) {
    if (node.kind === 'ink') continue
    blocks.set(node.id, node)
    if (node.kind !== 'card' || !node.item) continue
    const item = items.get(node.item)
    if (item && !item.trashed && tagged(node.tagIds, item.tagIds)) cards.add(item)
  }
  const found = text ? new Set(filterItems([...cards], text, [], bodies)) : cards
  const hits: (Point & { id: string })[] = []
  for (const node of blocks.values()) {
    if (node.kind === 'card') {
      const item = node.item && items.get(node.item)
      if (!item || !found.has(item) || !tagged(node.tagIds, item.tagIds)) continue
    } else {
      if (!tagged(node.tagIds)) continue
      const name = node.link && boardNames?.get(node.link.board)
      if (!matches(name ? [node.text, name].join(' ') : node.text)) continue
    }
    hits.push({ id: node.id, x: center(node).x, y: node.y })
  }
  for (const edge of scene.edges) {
    if (!tagged(edge.tagIds) || !matches(edge.text)) continue
    const from = blocks.get(edge.from)
    const to = blocks.get(edge.to)
    if (!from || !to) continue
    const a = ports(from, edge.start || 'r')
    const b = ports(to, edge.end || 'l')
    hits.push({ id: edge.id, x: (a.x + b.x) / 2, y: from.y === to.y ? from.y : (a.y + b.y) / 2 })
  }
  hits.sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return hits.map((hit) => hit.id)
}

// The camera and the preview use the same targets, even for an off-screen wire.
export function matchBlocks(scene: Scene, id: string): Block[] {
  const node = scene.nodes.find((n) => n.id === id)
  if (node) return [node]
  const wire = scene.edges.find((e) => e.id === id)
  return wire ? scene.nodes.filter((n) => n.id === wire.from || n.id === wire.to) : []
}

export function matchExcerpt(
  scene: Scene,
  items: ReadonlyMap<number, Item>,
  id: string,
  query: string,
  tags?: readonly Tag[],
  boardNames?: ReadonlyMap<number, string>,
  loaded?: Item
) {
  const node = scene.nodes.find((n) => n.id === id)
  const words = alias(parseTagQuery(query, tags).text).split(/\s+/).filter(Boolean)
  let fields: (string | undefined)[]
  if (node?.kind === 'card') {
    const live = node.item && items.get(node.item)
    if (!live || live.trashed) return
    const item = loaded?.id === live.id && loaded.updated === live.updated && !loaded.trashed ? loaded : live
    fields = [item.title, item.body, item.description, item.filename, item.url]
  } else if (node) fields = [node.text, node.link && boardNames?.get(node.link.board)]
  else fields = [scene.edges.find((e) => e.id === id)?.text]
  for (const field of fields) {
    if (!field) continue
    const line = field.normalize().replace(/\s+/gu, ' ').trim()
    const lower = alias(line)
    const word = words.find((word) => lower.includes(word))
    if (words.length && !word) continue
    const at = word ? lower.indexOf(word) : 0
    let end = at + Math.min(word?.length ?? 0, 60)
    let from = Math.max(0, at - 28)
    let to = Math.min(line.length, end + 68)
    // Keep a useful excerpt even when the passage contains a long URL or a
    // language with no spaces. Don't cut an emoji surrogate pair in half.
    if (from && line[from - 1] !== ' ') {
      const space = line.indexOf(' ', from)
      if (space !== -1 && space < at - 1) from = space + 1
      else if (/[\uDC00-\uDFFF]/.test(line[from])) from++
    }
    if (to < line.length && line[to] !== ' ') {
      const space = line.lastIndexOf(' ', to)
      if (space > end) to = space
      else if (/[\uDC00-\uDFFF]/.test(line[to])) to--
    }
    if (end < line.length && /[\uDC00-\uDFFF]/.test(line[end])) end++
    const beginsSentence = from > 1 && /[.!?…。！？]/u.test(line[from - 2]) && line[from - 1] === ' '
    const endsSentence = /[.!?…。！？]/u.test(line[to - 1])
    return {
      before: (from && !beginsSentence ? '…' : '') + line.slice(from, at),
      match: line.slice(at, end),
      after: line.slice(end, to) + (to < line.length && !endsSentence ? '…' : ''),
    }
  }
}
