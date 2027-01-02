import { FolderInput } from 'lucide-react'
import { toast } from 'sonner'
import { tr } from './i18n.ts'
import { label, type BoardInfo, type Folder, type Place } from './model'
import type { BoardDocument } from './board/document'
import type { Store } from './useLibrary'
import type { Action, Show } from './ui'

export type BoardTarget = {
  board: BoardInfo
  generation?: string
  // An active board must have a loaded editor, even when opened from the tree.
  editor?: BoardDocument | null
}

export type TreeSource =
  | ({ type: 'moveBoard' } & BoardTarget)
  | { type: 'moveFolder'; folder: Folder; generation?: string; descendants: Set<number> }

export function boardTarget(s: Store, board: BoardInfo, active: boolean): BoardTarget {
  return {
    board,
    generation: s.lib.generation ?? s.lib.identity,
    editor: active ? s.activeBoardDocument.current : undefined,
  }
}

// An active board may have pending changes. Only a save by the original
// editor may advance the version that the user chose to move or trash.
export async function confirmedBoard(s: Store, target: BoardTarget, activeBoard: number) {
  const { board, generation, editor } = target
  const conflict = tr('Доска изменилась в другом окне')
  if (editor === null || (!editor && activeBoard === board.id)) throw Error(conflict)
  if (editor) {
    if (s.activeBoardDocument.current !== editor || editor.file.id !== board.id) throw Error(conflict)
    if (!(await editor.flush())) throw Error(editor.getSnapshot().reason || conflict)
    if (s.activeBoardDocument.current !== editor || editor.dirty) throw Error(conflict)
  }
  const current = s.latest()
  const live = current.boards?.find((b) => b.id === board.id)
  const version = editor?.file.version ?? board.version
  if (
    (current.generation ?? current.identity) !== generation ||
    !live ||
    live.scope !== board.scope ||
    live.name !== board.name ||
    (editor ? live.version > version : live.version !== version)
  )
    throw Error(conflict)
  return version
}

export function moveBoardAction(s: Store, board: BoardInfo, active: boolean, show: Show): Action | false {
  return (
    !!s.lib.treeMoves &&
    board.id > 0 && {
      name: tr('Переместить'),
      icon: <FolderInput />,
      on: () => show({ type: 'moveBoard', ...boardTarget(s, board, active) }),
    }
  )
}

// A folder can return to the project root. Only boards have an Inbox scope.
export function treeDestination(source: TreeSource, p: Place) {
  if (p.type === 'plan' || p.type === 'trash') return
  const scope = p.type === 'inbox' ? -1 : p.id
  if (source.type === 'moveBoard') return source.board.scope === scope ? undefined : scope
  if (scope < 0 || source.folder.parent === scope || source.descendants.has(scope)) return
  return scope
}

export async function moveInTree(
  s: Store,
  source: TreeSource,
  scope: number,
  activeBoard: number,
  visit: (b: BoardInfo) => void
) {
  const current = s.latest()
  const conflict = tr('Данные изменились в другом окне. Обновите библиотеку и повторите.')
  if (
    !current.treeMoves ||
    !source.generation ||
    (current.generation ?? current.identity) !== source.generation
  )
    throw Error(conflict)
  const destination: Place =
    scope === -1 ? { type: 'inbox', id: 0 } : scope ? { type: 'folder', id: scope } : { type: 'all', id: 0 }
  if (treeDestination(source, destination) === undefined) return
  const name = source.type === 'moveFolder' && scope === 0 ? tr('Проекты') : label(current, destination)
  let renamed = ''
  if (source.type === 'moveFolder') {
    const { id, name, parent } = source.folder
    await s.rpc('moveFolder', { id, name, scope: parent, folder: scope })
  } else {
    const version = await confirmedBoard(s, source, activeBoard)
    const { id } = source.board
    const saved = await s.api.rpc<BoardInfo>('moveBoard', { id, version, scope })
    if (saved.name !== source.board.name) renamed = saved.name
    await s.refresh()
    const after = s.latest()
    if ((after.generation ?? after.identity) !== source.generation) return
    const moved = after.boards?.find((b) => b.id === id && b.scope === scope)
    if (moved && source.editor) visit(moved)
  }
  toast.success(tr('Перемещено в «{name}»', { name }), renamed ? { description: renamed } : undefined)
}
