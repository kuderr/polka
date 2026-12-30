import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Presentation, Search, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { boardCatalog } from './boardCatalog'
import { language, tr } from './i18n'
import { keepActiveFocus } from './MenuItems'
import { alias, type BoardInfo } from './model'
import { Modal } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import './boardTrash.css'

type Props = { s: Store; shelf: Shelf }

export function TrashSwitch({ s, shelf }: Props) {
  const sections = [
    { boards: false, label: tr('Материалы'), count: shelf.trashCount },
    { boards: true, label: tr('Доски'), count: s.lib.trashedBoards?.length ?? 0 },
  ]
  return (
    <div className="trash-switch" role="group" aria-label={tr('Корзина')}>
      {sections.map(({ boards, label, count }) => (
        <Button
          key={label}
          variant="ghost"
          size="sm"
          aria-label={label}
          aria-description={String(count)}
          aria-pressed={shelf.boardTrash === boards}
          disabled={!count}
          onClick={() => shelf.showBoardTrash(boards)}
        >
          {label}
          <span>{count}</span>
        </Button>
      ))}
    </div>
  )
}

export function BoardTrash({ s, shelf }: Props) {
  const { trashedBoards, folders } = s.lib
  const locale = language()
  const catalog = useMemo(
    () => boardCatalog(trashedBoards ?? [], folders, tr('Все материалы'), tr('Входящие'), locale),
    [trashedBoards, folders, locale]
  )
  const words = alias(s.query.trim()).split(/\s+/)
  const matches = catalog.filter(({ terms }) => words.every((word) => terms.includes(word)))
  const [confirm, setConfirm] = useState<BoardInfo>()
  const [busy, setBusy] = useState(false)
  const returnTo = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!busy && document.activeElement === document.body) returnTo.current?.focus()
  }, [busy])

  async function change({ id, version }: BoardInfo, action: 'restoreBoard' | 'purgeBoard') {
    if (busy) return
    const row = returnTo.current?.closest('li')
    const adjacent = row?.nextElementSibling ?? row?.previousElementSibling
    setBusy(true)
    const result = await s.run(async () => {
      if (action === 'restoreBoard') return s.api.rpc<BoardInfo>(action, { id, version })
      await s.api.rpc(action, { id, version })
      return null
    })
    if (result !== undefined)
      returnTo.current =
        adjacent?.querySelector('button') ?? document.querySelector('.trash-switch [aria-pressed=true]')
    // Another window may already have restored this board. Refresh on conflicts too.
    await s.refresh()
    setConfirm(undefined)
    setBusy(false)
    if (result === null) toast.success(tr('Доска удалена навсегда'))
    else if (result) {
      toast.success(tr('Доска «{name}» восстановлена', { name: result.name }), {
        action: {
          label: tr('Открыть'),
          onClick: () => {
            const board = s.latest().boards?.find((b) => b.id === id)
            if (board) shelf.visit(board)
          },
        },
      })
    }
  }

  return (
    <>
      {matches.length ? (
        <ul className="board-trash" aria-label={tr('Удалённые доски')}>
          {matches.map(({ board, parent }) => (
            <li key={board.id} data-board-id={board.id}>
              <span className="board-trash-symbol" aria-hidden="true">
                <Presentation />
              </span>
              <div className="board-trash-name">
                <h2 dir="auto">{board.name}</h2>
                <p dir="auto">{parent || tr('Все материалы')}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-description={board.name}
                onClick={(event) => {
                  returnTo.current = event.currentTarget
                  void change(board, 'restoreBoard')
                }}
              >
                <Undo2 />
                {tr('Восстановить')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="board-trash-remove"
                aria-label={tr('Удалить навсегда')}
                aria-description={board.name}
                title={tr('Удалить навсегда')}
                disabled={busy}
                onClick={(event) => {
                  returnTo.current = event.currentTarget
                  setConfirm(board)
                }}
              >
                <Trash2 />
                <span>{tr('Удалить навсегда')}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty small-empty">
          <Search />
          <h2>{tr('Ничего не найдено')}</h2>
          <Button variant="outline" onClick={() => s.search('')}>
            {tr('Сбросить поиск')}
          </Button>
        </div>
      )}
      {confirm && (
        <Modal
          title={tr('Удалить доску навсегда?')}
          description={tr(
            'Доску «{name}» можно будет восстановить только из резервной копии. Материалы останутся в библиотеке.',
            { name: confirm.name }
          )}
          width="sm:max-w-sm wrap-anywhere"
          close={() => !busy && setConfirm(undefined)}
          onCloseAutoFocus={(event) => {
            keepActiveFocus(event)
            if (event.defaultPrevented) return
            event.preventDefault()
            returnTo.current?.focus()
          }}
        >
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>
              {tr('Отмена')}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void change(confirm, 'purgeBoard')}>
              {tr('Удалить навсегда')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
