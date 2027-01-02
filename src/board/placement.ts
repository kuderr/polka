import { tr } from '../i18n.ts'
import type { Api } from '../api'
import type { BoardInfo, Library } from '../model'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import { hasBoardDraft, type BoardFile } from './document.ts'
import { boardItemIds, boardItems, cardSizes } from './images.ts'
import { hasAnchor, validDestination } from './links.ts'
import { bounds, emptyScene, makeCards, round, sceneLimit, type Block, type Scene } from './scene.ts'

export type Placement = {
  generation: string
  board: BoardInfo
  ids: number[]
  cards: Block[]
  anchor: string
  item: number
}

function currentLibrary(s: Store, generation: string) {
  const lib = s.latest()
  if (!lib.boardPlacement || (lib.generation ?? lib.identity) !== generation)
    throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
  return lib
}

function checkDestination(s: Store, generation: string, board: BoardInfo, undo = false) {
  const lib = currentLibrary(s, generation)
  // The write receipt can be newer than the local catalog after a failed
  // refresh. For undo the server checks that exact version and exact nodes.
  if (board.id && !undo) {
    const current = lib.boards?.find((b) => b.id === board.id)
    if (!current) throw Error(tr('Доска не найдена'))
    if (current.version !== board.version || current.scope !== board.scope)
      throw Error(tr('Доска изменилась в другом окне'))
  }
  const active = s.activeBoardDocument.current
  if ((active?.dirty && active.file.id === board.id) || (board.id && hasBoardDraft(generation, board)))
    throw Error(tr('Сначала сохрани правки на этой доске.'))
  return lib
}

function sources(lib: Library, ids: Set<number>) {
  const items = boardItems(ids, lib.items)
  if (!ids.size || items.size !== ids.size || [...items.values()].some((item) => item.trashed))
    throw Error(tr('Материал недоступен'))
  return items
}

// Without a camera, put a compact group beside the existing content. Include
// drawings in the bounds. A shelf placement should never cover a sketch.
export function layoutPlacement(scene: Scene, ids: number[], sizes: Awaited<ReturnType<typeof cardSizes>>) {
  const cards = makeCards(emptyScene(), ids, { x: 0, y: 0 }, sizes)
  if (!scene.nodes.length || !cards.length) return cards
  const area = bounds(scene.nodes)
  const group = bounds(cards)
  const right = area.x + area.width + 100
  const left = right + group.width <= 1_000_000 ? right : area.x - group.width - 100
  const top = Math.min(area.y, 1_000_000 - group.height)
  if (left < -1_000_000) {
    // Both horizontal edges are occupied. Fall back to the canvas collision
    // search, treating ink as a solid object for this off-screen insertion.
    const obstacles = scene.nodes.map((node) => ({ ...node, kind: 'rect' as const }))
    return makeCards({ nodes: obstacles, edges: [] }, ids, { x: 0, y: 0 }, sizes)
  }
  return cards.map((card) => ({
    ...card,
    x: round(left + card.x - group.x),
    y: round(top + card.y - group.y),
  }))
}

export async function preparePlacement(
  s: Store,
  generation: string,
  board: BoardInfo,
  ids: number[],
  signal: AbortSignal
): Promise<Placement> {
  const requested = new Set(ids)
  if (requested.size > 3000) throw Error(tr('Выбери до 3000 карточек для одной доски'))
  const lib = checkDestination(s, generation, board)
  const items = sources(lib, requested)
  const file = board.id ? await s.api.rpc<BoardFile>('board', { id: board.id }, signal) : undefined
  if (file && (file.id !== board.id || file.version !== board.version || file.scope !== board.scope))
    throw Error(tr('Доска изменилась в другом окне'))
  const scene = file?.scene ?? emptyScene()
  const existing = boardItemIds(scene.nodes)
  const missing = [...requested].filter((id) => !existing.has(id))
  if (scene.nodes.length + missing.length > 3000)
    throw Error(tr('Для следующих материалов создайте ещё одну доску'))
  const sizes = await cardSizes(
    s.api,
    missing.filter((id) => items.get(id)?.cover),
    (id) => items.get(id),
    () => !signal.aborted
  )
  signal.throwIfAborted()
  const cards = layoutPlacement(scene, missing, sizes)
  const limit = sceneLimit({ nodes: cards, edges: [] })
  if (limit) throw Error(limit)
  const first = cards[0] ?? scene.nodes.find((node) => node.kind === 'card' && node.item === ids[0])!
  return { generation, board, ids: [...requested], cards, anchor: first.id, item: first.item! }
}

export async function changePlacement(s: Store, result: Placement, mode: 'add' | 'undo') {
  const { generation, board, ids, cards } = result
  if (!cards.length) {
    // Nothing to write. Revalidate *after* reading the board, since Trash
    // can change independently of its version.
    if (!(await s.refresh())) throw Error(tr('Не удалось связаться с Polka. Проверь подключение.'))
    sources(checkDestination(s, generation, board), new Set(ids))
    return result
  }
  checkDestination(s, generation, board, mode === 'undo')
  const stamp = await savePlacement(s.api, board, cards, ids, mode)
  await s.refresh()
  return { ...result, board: { ...board, ...stamp } }
}

export function savePlacement(
  api: Pick<Api, 'rpc'>,
  board: BoardInfo,
  cards: Block[],
  ids: number[],
  mode: 'add' | 'undo'
) {
  return api.rpc<Pick<BoardInfo, 'id' | 'version'>>('placeBoardCards', {
    id: board.id,
    ids: mode === 'add' ? ids : undefined,
    version: board.version,
    scope: board.scope,
    name: board.name,
    mode,
    scene: { nodes: cards, edges: [] },
  })
}

export async function showPlacement(s: Store, shelf: Shelf, result: Placement, signal?: AbortSignal) {
  const { generation, board, anchor, item } = result
  currentLibrary(s, generation)
  const file = await s.api.rpc<BoardFile>('board', { id: board.id }, signal)
  if (!(await s.refresh())) throw Error(tr('Не удалось связаться с Polka. Проверь подключение.'))
  signal?.throwIfAborted()
  const lib = currentLibrary(s, generation)
  const live = lib.boards?.find((b) => b.id === board.id)
  if (!live) throw Error(tr('Доска не найдена'))
  validDestination(live, file)
  if (
    !hasAnchor(file.scene, anchor, lib) ||
    !file.scene.nodes.some((n) => n.id === anchor && n.item === item)
  )
    throw Error(tr('Материал недоступен'))
  if (s.activeBoardDocument.current?.dirty || hasBoardDraft(generation, live))
    throw Error(tr('Сначала сохрани правки на этой доске.'))
  // Pin the exact board during navigation, including a racing delete.
  shelf.visit(live, 0, { generation, target: live.id, steps: [], file, arrival: { node: anchor } })
}
