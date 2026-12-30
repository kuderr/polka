import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { explain } from './api'
import { tr } from './i18n.ts'
import { chain, type BoardInfo } from './model'
import { Modal, type Action, type Show } from './ui'
import type { BoardDocument } from './board/document'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

export type TrashBoardTarget = {
  type: 'trashBoard'
  board: BoardInfo
  generation?: string
  // An active board must have a loaded editor, even when opened from the tree.
  editor?: BoardDocument | null
}

export function trashBoardAction(s: Store, board: BoardInfo, active: boolean, show: Show): Action | false {
  // Old servers only know permanent deletion. Never fall back to that operation.
  if (!board.id || !Array.isArray(s.lib.trashedBoards)) return false
  return {
    name: tr('Удалить доску'),
    icon: <Trash2 />,
    warn: true,
    on: () =>
      show({
        type: 'trashBoard',
        board,
        generation: s.lib.generation ?? s.lib.identity,
        editor: active ? s.activeBoardDocument.current : undefined,
      }),
  }
}

export function TrashBoard({
  s,
  shelf,
  target,
  close,
}: {
  s: Store
  shelf: Shelf
  target: TrashBoardTarget
  close: () => void
}) {
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const { board, generation, editor } = target
  const { id, scope, name } = board
  const path =
    scope === -1
      ? tr('Входящие')
      : scope === 0
        ? tr('Все материалы')
        : chain(s.lib.folders, scope)
            .map((folder) => folder.name)
            .join(' › ')

  async function submit() {
    if (busy || error) return
    wait(true)
    try {
      const conflict = tr('Доска изменилась в другом окне')
      if (editor === null || (!editor && shelf.activeBoard === id)) throw Error(conflict)
      if (editor) {
        if (s.activeBoardDocument.current !== editor || editor.file.id !== id) throw Error(conflict)
        if (!(await editor.flush())) {
          fail(editor.getSnapshot().reason || conflict)
          return
        }
        if (s.activeBoardDocument.current !== editor || editor.dirty) throw Error(conflict)
      }
      const current = s.latest()
      const live = current.boards?.find((b) => b.id === id)
      // Only a save by the original editor may advance the confirmed version.
      // A replacement editor or another window's newer version needs a fresh decision.
      const version = editor?.file.version ?? board.version
      if (
        !Array.isArray(current.trashedBoards) ||
        (current.generation ?? current.identity) !== generation ||
        !live ||
        live.scope !== scope ||
        live.name !== name ||
        (editor ? live.version > version : live.version !== version)
      )
        throw Error(conflict)
      await s.api.rpc('trashBoard', { id, version })
      await s.refresh()
      if (editor) {
        const next = s.latest().boards?.find((b) => b.scope === scope && b.id !== id)
        shelf.chooseBoard(next?.id ?? 0)
      }
      close()
      toast.success(tr('Доска перемещена в корзину'))
    } catch (e) {
      fail(explain(e))
      await s.refresh()
    } finally {
      wait(false)
    }
  }

  return (
    <Modal
      title={tr('Удалить доску?')}
      close={() => !busy && close()}
      width="sm:max-w-sm"
      showCloseButton={!busy}
    >
      <div className="min-w-0 wrap-anywhere">
        <p className="text-sm font-medium">{name}</p>
        <p className="muted">{path}</p>
      </div>
      <p className="muted">{tr('Доску можно вернуть из корзины. Материалы останутся на полке.')}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button variant="destructive" disabled={busy || !!error} onClick={() => void submit()}>
          {tr('В корзину')}
        </Button>
      </div>
    </Modal>
  )
}
