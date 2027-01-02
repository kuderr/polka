import { useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, Presentation, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { isDialogFocusTarget } from '@/components/ui/dialog'
import { explain } from './api'
import { BoardDirectory } from './BoardDirectory'
import { changePlacement, preparePlacement, showPlacement, type Placement } from './board/placement'
import { tr } from './i18n'
import type { BoardInfo } from './model'
import { FolderSelect, Modal, type Action } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import './boardPlacement.css'

export type BoardPlacementTarget = {
  type: 'placeBoard'
  generation: string
  scope: number
  ids: number[]
  focusOrigin: Element | null
}

type Props = {
  s: Store
  shelf: Shelf
  target: BoardPlacementTarget
  close: () => void
  placed?: (result: Placement) => void
}

function title({ board, cards, ids }: Placement) {
  const name = board.name
  if (!cards.length) return tr('Уже на доске «{name}»', { name })
  return ids.length > 1 ? tr('Доска ·') + ' ' + name : tr('Добавлено в «{name}»', { name })
}

function report({ s, shelf, target }: Props, result: Placement) {
  const added = result.cards.length
  const existing = result.ids.length - added
  let busy = false
  async function act(command: 'undo' | 'show') {
    if (busy) return
    busy = true
    try {
      if (command === 'undo') {
        await changePlacement(s, result, 'undo')
        // Keyboard undo may also be invoked after moving to another result.
        if (document.activeElement?.closest('[data-sonner-toast]') && isDialogFocusTarget(target.focusOrigin))
          target.focusOrigin.focus({ preventScroll: true })
        toast.success(tr('Добавление на доску отменено'))
      } else await showPlacement(s, shelf, result)
      forget?.()
      toast.dismiss(notice)
    } catch (reason) {
      // Only a successful action consumes the undo. A dropped connection
      // can be retried against the same server-side version.
      toast.error(explain(reason))
      if (await s.refresh()) {
        const live = s.latest().boards?.find((board) => board.id === result.board.id)
        if (!live || live.version !== result.board.version) {
          forget?.()
          toast.dismiss(notice)
          return
        }
      }
      busy = false
    }
  }
  const undo = () => void act('undo')
  const forget = added ? s.rememberUndo(undo) : undefined
  const notice = toast(title(result), {
    className: 'placement-result',
    duration: 8500,
    description:
      added && result.ids.length > 1
        ? existing
          ? tr('Добавлено {added} · Уже было {existing}', { added, existing })
          : tr('Добавлено · {count}', { count: added })
        : undefined,
    cancel: added ? (
      <button data-button data-cancel onClick={undo}>
        {tr('Отменить')}
      </button>
    ) : undefined,
    action: {
      label: tr('Показать'),
      onClick: (event) => {
        event.preventDefault()
        // Let Sonner return focus before an already mounted canvas receives
        // its new selection. Otherwise it restores the previous node later.
        const active = document.activeElement
        if (
          active instanceof HTMLElement &&
          active.closest('[data-sonner-toast]')?.contains(event.currentTarget)
        )
          active.blur()
        void act('show')
      },
    },
  })
}

// Keep the full note, including an open match and both scroll positions,
// mounted behind the chooser. A modal cannot use the shelf's outside toast.
export function useCardPlacement(s: Store, shelf: Shelf, id: number, active: boolean, close: () => void) {
  const [target, setTarget] = useState<BoardPlacementTarget>()
  const [result, placed] = useState<Placement>()
  const generation = s.lib.generation ?? s.lib.identity
  const action: Action | null =
    active && generation && shelf.placementPicker && shelf.canPlaceOnBoard
      ? {
          name: tr('На доску'),
          icon: <Presentation />,
          on: (origin) =>
            setTarget({
              type: 'placeBoard',
              ids: [id],
              generation,
              scope: shelf.scope,
              focusOrigin: origin?.closest('.card-dialog')
                ? origin
                : document.querySelector('.detail-foot [aria-haspopup=menu]'),
            }),
        }
      : null
  return {
    action,
    dialog: target && (
      <BoardPlacement
        s={s}
        shelf={shelf}
        target={target}
        close={() => setTarget(undefined)}
        placed={placed}
      />
    ),
    notice: active && result && !target && (
      <CardPlacementNotice s={s} shelf={shelf} result={result} done={() => placed(undefined)} close={close} />
    ),
  }
}

function CardPlacementNotice({
  s,
  shelf,
  result,
  done,
  close,
}: {
  s: Store
  shelf: Shelf
  result: Placement
  done: () => void
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [])
  function dismiss() {
    done()
    document.querySelector<HTMLElement>('.detail-foot [aria-haspopup=menu]')?.focus({ preventScroll: true })
  }
  async function act(command: 'undo' | 'show') {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    try {
      if (command === 'undo') {
        await changePlacement(s, result, 'undo')
        if (request.signal.aborted) return
        toast.success(tr('Добавление на доску отменено'))
        dismiss()
      } else {
        await showPlacement(s, shelf, result, request.signal)
        if (!request.signal.aborted) close()
      }
    } catch (reason) {
      if (request.signal.aborted) return
      setError(explain(reason))
      await s.refresh()
      pending.current = null
      setBusy(false)
    }
  }
  return (
    <div className="card-recovery mb-2">
      <span role={error ? 'alert' : 'status'}>{error || title(result)}</span>
      {!!result.cards.length && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('undo')}>
          <Undo2 /> {tr('Отменить')}
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void act('show')}>
        {tr('Показать')}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={dismiss}>
        {tr('Готово')}
      </Button>
    </div>
  )
}

export function BoardPlacement(props: Props) {
  const { s, target, close } = props
  const { ids, generation, focusOrigin } = target
  const lastKey = 'polka.placeBoard.' + generation
  const [last] = useState(() => Number(localStorage.getItem(lastKey)))
  const [name, setName] = useState<string | undefined>(() => (s.lib.boards?.length ? undefined : ''))
  const [scope, setScope] = useState(target.scope)
  const [pending, setPending] = useState<number>()
  const [error, setError] = useState('')
  const directory = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController | null>(null)
  const writing = useRef(false)
  const creating = name !== undefined
  const source = ids.length === 1 ? s.lib.items.find((i) => i.id === ids[0]) : undefined
  useLayoutEffect(() => () => request.current?.abort(), [])
  function cancel() {
    if (writing.current) return
    request.current?.abort()
    close()
  }
  async function place(board: BoardInfo) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(board.id)
    setError('')
    try {
      const prepared = await preparePlacement(s, generation, board, ids, controller.signal)
      if (controller.signal.aborted) return
      writing.current = !!prepared.cards.length
      const result = await changePlacement(s, prepared, 'add')
      const current = s.latest()
      if (controller.signal.aborted || (current.generation ?? current.identity) !== generation) return
      try {
        localStorage.setItem(lastKey, String(result.board.id))
      } catch {
        // The placement already succeeded. This is only a local preference.
      }
      close()
      if (props.placed) props.placed(result)
      else report(props, result)
    } catch (reason) {
      if (controller.signal.aborted) return
      await s.refresh()
      setError(explain(reason))
      if (board.id) directory.current?.querySelector('input')?.focus()
    } finally {
      writing.current = false
      request.current = null
      setPending(undefined)
    }
  }

  return (
    <Modal
      title={creating ? tr('Новая доска') : tr('На доску')}
      description={source?.title || tr('Выбрано {count}', { count: ids.length })}
      width="board-placement grid-cols-1 sm:max-w-sm"
      focusOrigin={focusOrigin}
      onCloseAutoFocus={(event) => {
        if (isDialogFocusTarget(focusOrigin) || document.activeElement !== document.body) return
        // The source may have left these results while the chooser was open.
        const search = document.querySelector('.quick-search input')
        if (isDialogFocusTarget(search)) {
          event.preventDefault()
          search.focus({ preventScroll: true })
        }
      }}
      close={cancel}
    >
      {error && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {error}
        </p>
      )}
      <div ref={directory} hidden={creating}>
        <BoardDirectory
          lib={s.lib}
          scope={target.scope}
          active={0}
          placement={{ last, pending }}
          visit={place}
          create={(value) => {
            setError('')
            setName(value)
          }}
        />
      </div>
      {creating && (
        <form
          className="grid min-w-0 gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim()) void place({ id: 0, version: 0, scope, name: name.trim() })
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              (event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat)
            )
              event.preventDefault()
          }}
        >
          <Input
            autoFocus
            aria-label={tr('Название доски')}
            placeholder={tr('Название доски')}
            value={name}
            maxLength={96}
            disabled={pending !== undefined}
            onChange={(e) => setName(e.target.value)}
          />
          <FolderSelect
            board
            wide
            root={tr('Все материалы')}
            folders={s.lib.folders}
            value={scope}
            change={setScope}
          />
          <div className="flex flex-wrap justify-end gap-2">
            {!!s.lib.boards?.length && (
              <Button
                variant="ghost"
                type="button"
                disabled={pending !== undefined}
                onClick={() => {
                  setError('')
                  setName(undefined)
                  requestAnimationFrame(() => directory.current?.querySelector('input')?.focus())
                }}
              >
                {tr('Назад')}
              </Button>
            )}
            <Button type="submit" disabled={!name.trim() || pending !== undefined}>
              {pending !== undefined && <LoaderCircle className="animate-spin" />}
              {tr('Создать и добавить')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
