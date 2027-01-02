import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ClipboardList, Folder, Presentation, Search, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { boardCatalog } from './boardCatalog'
import { language, tr } from './i18n'
import { keepActiveFocus } from './MenuItems'
import { alias, type RemovedGroup } from './model'
import { Hint, Modal } from './ui'
import type { Store } from './useLibrary'
import type { Shelf, TrashTab } from './useShelf'
import './boardTrash.css'

type Props = { s: Store; shelf: Shelf }

export function TrashSwitch({ s, shelf }: Props) {
  const sections: { tab: TrashTab; label: string; count: number }[] = [
    { tab: 'materials', label: tr('Материалы'), count: shelf.trashCount },
    { tab: 'boards', label: tr('Доски'), count: s.lib.trashedBoards?.length ?? 0 },
  ]
  if (shelf.groupCount) sections.push({ tab: 'groups', label: tr('Папки и списки'), count: shelf.groupCount })
  return (
    <div className="view-toggle trash-switch" role="group" aria-label={tr('Корзина')}>
      {sections.map(({ tab, label, count }) => (
        <button
          key={tab}
          aria-label={label}
          aria-description={String(count)}
          aria-pressed={shelf.trashTab === tab}
          disabled={!count}
          onClick={() => shelf.showTrashTab(tab)}
        >
          <span>{label}</span>
          <span className="trash-count">{count}</span>
        </button>
      ))}
    </div>
  )
}

type Removed = RemovedGroup & { kind: 'board' | 'folder' | 'study_list' }
type Row = { target: Removed; parent: string; terms: string }

function focusTrashControl(preferred: HTMLButtonElement | null) {
  const fallback = document.querySelector<HTMLButtonElement>(
    '.trash-switch button[aria-pressed=true]:enabled, .view-options .view-toggle button[aria-pressed=true]'
  )
  const target = preferred?.isConnected && !preferred.disabled ? preferred : fallback
  ;(target ?? document.querySelector<HTMLButtonElement>('.page-label button'))?.focus()
}

export function RemovedObjects({ s, shelf }: Props) {
  const { trashedBoards, folders, entityTrash } = s.lib
  const locale = language()
  const boards = shelf.trashTab === 'boards'
  const catalog = useMemo<Row[]>(() => {
    if (boards)
      return boardCatalog(trashedBoards ?? [], folders, tr('Все материалы'), tr('Входящие'), locale).map(
        ({ board, parent, terms }) => ({ target: { ...board, kind: 'board' }, parent, terms })
      )
    const rows: Row[] = []
    function append(groups: RemovedGroup[], kind: Removed['kind'], parent: string) {
      for (const group of groups)
        rows.push({ target: { ...group, kind }, parent, terms: alias(group.name + ' ' + parent) })
    }
    append(entityTrash?.folders ?? [], 'folder', tr('Папка'))
    append(entityTrash?.studyLists ?? [], 'study_list', tr('Список изучения'))
    const order = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
    return rows.sort((a, b) => order.compare(a.target.name, b.target.name) || a.target.id - b.target.id)
  }, [boards, trashedBoards, folders, entityTrash, locale])
  const [reverse, reverseOrder] = useState(false)
  const words = alias(s.query.trim()).split(/\s+/)
  const matches = catalog.filter(({ terms }) => words.every((word) => terms.includes(word)))
  if (reverse) matches.reverse()
  const [confirm, setConfirm] = useState<Removed>()
  const [busy, setBusy] = useState(false)
  const returnTo = useRef<HTMLButtonElement>(null)

  async function change({ id, version, kind }: Removed, purge = false) {
    if (busy) return
    const row = returnTo.current?.closest('li')
    const adjacent = row?.nextElementSibling ?? row?.previousElementSibling
    setBusy(true)
    const result = await s.run(async () => {
      const args = { id, version, mode: kind }
      if (!purge) return s.api.rpc<RemovedGroup>(kind === 'board' ? 'restoreBoard' : 'restoreGroup', args)
      await s.api.rpc(kind === 'board' ? 'purgeBoard' : 'purgeGroup', args)
      return null
    })
    if (result !== undefined)
      returnTo.current =
        adjacent?.querySelector('button') ?? document.querySelector('.trash-switch [aria-pressed=true]')
    // Another client may already have restored the object.
    await s.refresh()
    setConfirm(undefined)
    setBusy(false)
    shelf.restoreTrashFocus(() => focusTrashControl(returnTo.current))
    if (result === null)
      toast.success(kind === 'board' ? tr('Доска удалена навсегда') : tr('Удалено навсегда'))
    else if (result) {
      toast.success(
        kind === 'board'
          ? tr('Доска «{name}» восстановлена', { name: result.name })
          : tr('Восстановлено · {name}', { name: result.name }),
        {
          action: {
            label: tr('Открыть'),
            onClick: () => {
              const latest = s.latest()
              if ((latest.generation ?? latest.identity) !== (s.lib.generation ?? s.lib.identity)) return
              if (kind === 'board') {
                const board = latest.boards?.find((b) => b.id === id)
                if (board) shelf.visit(board)
              } else if (kind === 'folder' && latest.folders.some((f) => f.id === id))
                shelf.visitShelf({ type: 'folder', id })
              else if (kind === 'study_list' && latest.plans.some((f) => f.id === id))
                s.go({ type: 'plan', id })
            },
          },
        }
      )
    }
  }

  return (
    <>
      {matches.length ? (
        <>
          <div className="list-head trash-head">
            <span className="list-title">
              <button onClick={() => reverseOrder(!reverse)} aria-pressed="true">
                {tr('Название')}
                {reverse ? <ArrowDown /> : <ArrowUp />}
              </button>
            </span>
            <span className="trash-meta">{boards ? tr('Папка') : tr('Материалы')}</span>
            <span aria-hidden className="trash-actions-space" />
          </div>
          <ul
            className="mat-list board-trash"
            aria-label={boards ? tr('Удалённые доски') : tr('Папки и списки')}
          >
            {matches.map(({ target, parent }) => (
              <li
                className="removed-row"
                key={target.kind + target.id}
                data-board-id={boards ? target.id : undefined}
                data-kind={target.kind}
              >
                <div className="material-surface">
                  <div className="preview small fallback" aria-hidden="true">
                    <div className="link-art" data-variant={boards ? 3 : target.kind === 'folder' ? 2 : 0}>
                      {boards ? <Presentation /> : target.kind === 'folder' ? <Folder /> : <ClipboardList />}
                    </div>
                  </div>
                  <div className="caption">
                    <h2 className="mat-title" dir="auto" title={target.name}>
                      {target.name}
                    </h2>
                    <span className="mat-source" dir="auto">
                      {boards ? (
                        <>
                          <span className="trash-type">{tr('Доска')}</span>
                          <span className="trash-mobile">{parent || tr('Все материалы')}</span>
                        </>
                      ) : (
                        <>
                          {parent}
                          {target.count !== undefined && (
                            <span className="trash-mobile"> · {target.count}</span>
                          )}
                        </>
                      )}
                    </span>
                  </div>
                  <span className="trash-meta" dir="auto" title={boards ? parent : undefined}>
                    {boards ? parent || tr('Все материалы') : (target.count ?? '—')}
                  </span>
                  <div className="trash-row-actions">
                    <Hint label={tr('Восстановить')}>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="trash-restore"
                        disabled={busy}
                        aria-label={tr('Восстановить')}
                        aria-description={target.name}
                        onClick={(event) => {
                          returnTo.current = event.currentTarget
                          void change(target)
                        }}
                      >
                        <Undo2 />
                        <span>{tr('Восстановить')}</span>
                      </Button>
                    </Hint>
                    <Hint label={tr('Удалить навсегда')}>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="board-trash-remove"
                        aria-label={tr('Удалить навсегда')}
                        aria-description={target.name}
                        disabled={busy}
                        onClick={(event) => {
                          returnTo.current = event.currentTarget
                          setConfirm(target)
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </Hint>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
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
          title={boards ? tr('Удалить доску навсегда?') : tr('Удалить навсегда?')}
          description={
            boards && s.lib.boardHistory
              ? tr('Доска «{name}» и её история будут удалены. Карточки и другие варианты останутся.', {
                  name: confirm.name,
                })
              : boards
                ? tr(
                    'Доску «{name}» можно будет восстановить только из резервной копии. Материалы останутся в библиотеке.',
                    { name: confirm.name }
                  )
                : tr(
                    '«{name}» можно будет восстановить только из резервной копии. Материалы останутся в библиотеке.',
                    { name: confirm.name }
                  )
          }
          width="sm:max-w-sm wrap-anywhere"
          close={() => !busy && setConfirm(undefined)}
          onCloseAutoFocus={(event) => {
            keepActiveFocus(event)
            if (event.defaultPrevented) return
            event.preventDefault()
            focusTrashControl(returnTo.current)
          }}
        >
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>
              {tr('Отмена')}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void change(confirm, true)}>
              {tr('Удалить навсегда')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
