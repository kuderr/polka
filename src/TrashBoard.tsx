import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { explain } from './api'
import { tr } from './i18n.ts'
import { chain, type BoardInfo } from './model'
import { Modal, type Action, type Show } from './ui'
import { boardTarget, confirmedBoard, type BoardTarget } from './TreeMove'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

export type TrashBoardTarget = { type: 'trashBoard' } & BoardTarget

export function trashBoardAction(s: Store, board: BoardInfo, active: boolean, show: Show): Action | false {
  // Old servers only know permanent deletion. Never fall back to that operation.
  if (!board.id || !Array.isArray(s.lib.trashedBoards)) return false
  return {
    name: tr('Удалить доску'),
    icon: <Trash2 />,
    warn: true,
    on: () => show({ type: 'trashBoard', ...boardTarget(s, board, active) }),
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
  const { board, editor } = target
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
      const version = await confirmedBoard(s, target, shelf.activeBoard)
      if (!Array.isArray(s.latest().trashedBoards)) throw Error(tr('Доска изменилась в другом окне'))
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
