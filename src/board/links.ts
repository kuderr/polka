import { tr } from '../i18n.ts'
import { alias, type BoardInfo, type Item, type Library } from '../model.ts'
import type { BoardFile } from './document'
import type { BoardPosition, BoardTrail, BoardLink } from './linkTypes'
import type { Block, Scene } from './scene'

export function activeTrail(lib: Library, id: number, trail?: BoardTrail) {
  if (id && trail?.target === id && trail.generation === (lib.generation ?? lib.identity)) return trail
}

// A step in Trash is recoverable. Only bypass permanently removed boards,
// never redirect a missing board or node to a similarly named replacement.
export function previousBoard(lib: Library, trail?: BoardTrail) {
  const steps = trail?.steps ?? []
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]
    if (lib.boards?.some((b) => b.id === step.board) || lib.trashedBoards?.some((b) => b.id === step.board))
      return step
  }
}

export function linkVisit(
  lib: Library,
  source: number,
  position: BoardPosition,
  target: BoardLink,
  trail?: BoardTrail,
  back = false
): BoardTrail {
  const current = activeTrail(lib, source, trail)
  const steps = current?.steps ?? []
  const generation = (lib.generation ?? lib.identity)!
  if (back) {
    const previous = previousBoard(lib, current)
    if (!previous || previous.board !== target.board) throw Error(tr('Доска не найдена'))
    return {
      generation,
      target: previous.board,
      steps: steps.slice(0, steps.indexOf(previous)),
      arrival: { position: previous.position },
    }
  }
  return {
    generation,
    target: target.board,
    steps: [...steps.slice(-63), { board: source, position }],
    arrival: target.node ? { node: target.node } : {},
  }
}

// Never fall back to another board in the same folder or to a similarly
// named block. A missing anchor needs a separate, explicit choice.
export function validDestination(board: BoardInfo, file: BoardFile) {
  if (file.id !== board.id || file.scope !== board.scope || file.version < board.version)
    throw Error(tr('Доска изменилась в другом окне'))
}

export function hasAnchor(scene: Scene, id: string, lib: Library) {
  const block = scene.nodes.find((b) => b.id === id)
  if (!block) return false
  if (block.kind === 'card') return lib.items.some((i) => i.id === block.item && !i.trashed)
  if (block.link) return !!lib.boards?.some((b) => b.id === block.link!.board)
  return true
}

export function blockTitle(
  block: Block,
  items: ReadonlyMap<number, Item>,
  boards: ReadonlyMap<number, BoardInfo>
) {
  if (block.kind === 'card') {
    const item = items.get(block.item!)
    if (!item || item.trashed) return
    return item.title.trim() || item.filename || tr('Карточка')
  }
  if (block.link) return boards.get(block.link.board)?.name || tr('Доска не найдена')
  return block.text?.trim() || (block.kind === 'ink' ? tr('Рисунок') : tr('Блок'))
}

export function anchorOptions(
  scene: Scene,
  items: ReadonlyMap<number, Item>,
  boards: ReadonlyMap<number, BoardInfo>
) {
  return scene.nodes
    .flatMap((block) => {
      if (block.link && !boards.has(block.link.board)) return []
      const name = blockTitle(block, items, boards)
      if (!name) return []
      return [{ block, name, terms: alias(name + ' ' + block.id) }]
    })
    .sort((a, b) => a.block.y - b.block.y || a.block.x - b.block.x)
}
