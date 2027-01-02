import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Ellipsis, FileDown, Fingerprint, Link2, Network } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { native, save } from './api'
import { cardDocument } from './cardDocument'
import { CardLoading } from './CardLoading'
import { tr } from './i18n'
import { copyOrSelect } from './ManualCopy'
import { cardReference, type CardAnchor } from './markdown'
import { keepActiveFocus } from './MenuItems'
import type { Item, Library } from './model'
import { copyLink } from './NoteLink'
import { copyMarkdown } from './share'
import { shareCards } from './share/actions'
import { itemTags } from './tags'
import type { BoardFile } from './board/document'
import { Modal, type ActionGroup, type Actions } from './ui'
import { useFullItem } from './useFullItem'
import type { Store } from './useLibrary'

const exportEvent = 'polka-export-card'
type Target = { id: number; updated: number; generation?: string; node?: string }
type ExportTarget = Target & { dialog: number }
const generation = (lib: Library) => lib.generation ?? lib.identity

function current(lib: Library, target: Target) {
  if (generation(lib) !== target.generation) return
  const item = lib.items.find((row) => row.id === target.id)
  if (item && !item.trashed && item.updated === target.updated) return item
}

function restoreCardFocus(event: Event, s: Store, target: Target) {
  keepActiveFocus(event)
  if (event.defaultPrevented || !current(s.latest(), target)) return
  const detail = document.querySelector<HTMLElement>(
    '.card-dialog[data-state=open] .detail-foot [aria-haspopup=menu]'
  )
  const owner =
    detail ??
    document.querySelector<HTMLElement>(
      target.node
        ? `.react-flow__node[data-id="${CSS.escape(target.node)}"]:not(.outside-focus)`
        : `[data-itemid="${target.id}"] .material-body, [data-study-item="${target.id}"]`
    )
  if (owner) {
    event.preventDefault()
    owner.focus({ preventScroll: true })
  }
}

// Shelf, detail and board share the same four single-card commands. A board
// adds its exact occurrence to the agent reference, never to the source URL.
function cardOutputs(s: Store, item: Item, anchor?: CardAnchor, shortcut?: string) {
  const target: Target = {
    id: item.id,
    updated: item.updated,
    generation: generation(s.lib),
    node: anchor?.node,
  }
  return {
    file: {
      name: tr('Сохранить как Markdown…'),
      icon: <FileDown />,
      on: () => window.dispatchEvent(new CustomEvent(exportEvent, { detail: target })),
    },
    compact: {
      name: tr('Скопировать как Markdown'),
      hint: tr('Название и адрес'),
      icon: <Copy />,
      shortcut,
      on: () => void copyMarkdown([item]),
    },
    source: !!item.url && {
      ...copyLink(item.url),
      name: tr('Скопировать ссылку на источник'),
      icon: <Link2 />,
    },
    agent: !!target.generation && {
      name: tr('Скопировать ID для агента'),
      hint: anchor?.board === 0 ? tr('Сначала сохрани доску') : tr('ID не даёт доступа к библиотеке'),
      disabled: anchor?.board === 0,
      icon: <Fingerprint />,
      on: async () => {
        const text = cardReference(target.generation, item.id, anchor)
        const available = () => {
          const lib = s.latest()
          return current(lib, target) && (!anchor || lib.boards?.some((b) => b.id === anchor.board))
        }
        if (!text || !available()) {
          toast.error(tr('Материал недоступен'))
          return
        }
        if (anchor) {
          try {
            // Board metadata alone cannot validate an occurrence: another
            // client may have removed the node or assigned its ID elsewhere.
            const board = await s.api.rpc<BoardFile>('board', { id: anchor.board })
            const matches = (file: BoardFile) =>
              file.scene.nodes.some((n) => n.id === anchor.node && n.kind === 'card' && n.item === item.id)
            const local = s.activeBoardDocument.current?.file
            const latest = s.latest().boards?.find((b) => b.id === anchor.board)
            if (
              board.id !== anchor.board ||
              !matches(board) ||
              (local?.id === anchor.board && !matches(local)) ||
              !latest ||
              latest.version > board.version ||
              !available()
            )
              throw Error()
          } catch {
            toast.error(tr('Материал недоступен'))
            return
          }
        }
        if (await copyOrSelect(text)) toast.success(tr('ID скопирован'))
      },
    },
  }
}

// Board and study menus keep their existing flat list.
export function cardShareActions(...args: Parameters<typeof cardOutputs>): Actions {
  const { file, compact, source, agent } = cardOutputs(...args)
  return [file, compact, source, agent]
}

export function copyMenu(...args: Parameters<typeof cardOutputs>): ActionGroup {
  const [s, item] = args
  const { file, compact, source, agent } = cardOutputs(...args)
  return {
    name: tr('Копирование и экспорт'),
    icon: <Copy />,
    items: [source, compact, agent, 'line', file, shareCards(s, [item.id])],
  }
}

export function moreCardActions(uses: () => void, items: Actions): ActionGroup {
  return {
    name: tr('Ещё действия'),
    icon: <Ellipsis />,
    items: [{ name: tr('Где используется'), icon: <Network />, on: uses }, ...items],
  }
}

// The export can open above an existing card. Keep its menu, location and
// keyboard focus intact, and pass only an ID and revision through the event.
export function CardExport({ s }: { s: Store }) {
  const [target, set] = useState<ExportTarget>()
  const active = useRef<ExportTarget | undefined>(undefined)
  const sequence = useRef(0)
  const notice = useRef<string | number | undefined>(undefined)
  useEffect(() => {
    const open = (event: Event) => {
      if (notice.current != null) toast.dismiss(notice.current)
      const next = { ...(event as CustomEvent<Target>).detail, dialog: ++sequence.current }
      active.current = next
      set(next)
    }
    window.addEventListener(exportEvent, open)
    return () => {
      active.current = undefined
      window.removeEventListener(exportEvent, open)
    }
  }, [])
  const row = target && current(s.lib, target)
  const { item, error, retry } = useFullItem(s.api, row)
  useEffect(() => {
    if (target && !row && active.current === target) {
      active.current = undefined
      set((open) => (open === target ? undefined : open))
      toast.error(tr('Карточка изменилась. Открой её заново.'))
    }
  }, [target, row])
  if (!target || !row) return null
  function finish(saved: boolean) {
    if (active.current !== target) return
    active.current = undefined
    set((open) => (open === target ? undefined : open))
    if (saved) {
      notice.current = native
        ? toast.success(tr('Файл сохранён'))
        : toast(tr('Запрос на скачивание отправлен в браузер'))
    }
  }
  if (!item)
    return (
      <CardLoading
        key={target.dialog}
        title={tr('Сохранить как Markdown')}
        error={error}
        retry={retry}
        close={() => finish(false)}
        onCloseAutoFocus={(event) => restoreCardFocus(event, s, target)}
      />
    )
  return (
    <ExportDialog
      key={target.dialog}
      s={s}
      target={target}
      item={item}
      active={() => active.current === target && !!current(s.latest(), target)}
      finish={finish}
    />
  )
}

function ExportDialog({
  s,
  target,
  item,
  active,
  finish,
}: {
  s: Store
  target: Target
  item: Item
  active: () => boolean
  finish: (saved: boolean) => void
}) {
  const [include, toggle] = useState(false)
  const [saving, busy] = useState(false)
  const pending = useRef<symbol | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pending.current = undefined
    }
  }, [])
  const [failed, fail] = useState(false)
  const tags = useMemo(() => itemTags(item, s.lib.tags).map((tag) => tag.name), [item, s.lib.tags])
  const file = useMemo(() => cardDocument(item, include ? tags : []), [item, include, tags])
  const blocked = !!s.api.conn.key && file.text.includes(s.api.conn.key)
  function close() {
    if (!pending.current) finish(false)
  }
  async function submit(action: 'save' | 'copy') {
    if (pending.current || blocked || !active()) return
    const operation = Symbol()
    pending.current = operation
    const available = () => mounted.current && pending.current === operation && active()
    busy(true)
    fail(false)
    try {
      if (action === 'copy') {
        // Keep the export open beneath the manual fallback so it can restore
        // focus to Copy. Obsolete operations must not open that fallback.
        if ((await copyOrSelect(file.text, available)) && available()) {
          finish(false)
          toast.success(tr('Скопировано в Markdown'))
        }
      } else {
        const blob = new Blob([file.text], { type: 'text/markdown;charset=utf-8' })
        // The native save may already be accepted; ignore only its stale UI.
        const saved = await save(blob, file.name)
        if (available()) finish(saved)
      }
    } catch {
      if (available()) fail(true)
    } finally {
      if (available()) busy(false)
      if (pending.current === operation) pending.current = undefined
    }
  }
  return (
    <Modal
      title={tr('Сохранить как Markdown')}
      description={tr(
        'В файл войдёт весь текст заметки, включая личные записи. Вложения и обложки останутся в Polka.'
      )}
      close={close}
      showCloseButton={false}
      onCloseAutoFocus={(event) => restoreCardFocus(event, s, target)}
      width="sm:max-w-md"
    >
      <div className="flex items-start gap-2 text-sm font-medium min-w-0">
        <FileDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <bdi className="wrap-anywhere">{file.name}</bdi>
      </div>
      {!!tags.length && (
        <label className="grid min-w-0 grid-cols-[auto_1fr] items-start gap-x-2 gap-y-1 text-sm">
          <Checkbox
            aria-label={tr('Включить теги')}
            checked={include}
            disabled={saving}
            onCheckedChange={(checked) => toggle(checked === true)}
            className="mt-0.5"
          />
          {tr('Включить теги')}
          <span className="col-start-2 text-muted-foreground wrap-anywhere">
            {tags.map((tag) => '#' + tag).join(' · ')}
          </span>
        </label>
      )}
      {file.omitted && (
        <p className="text-sm text-muted-foreground">
          {tr('Ссылка на источник может быть приватной и не войдёт в файл.')}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {tr('Не удалось сохранить Markdown')}
        </p>
      )}
      {blocked ? (
        <p role="alert" className="text-sm text-destructive">
          {tr('Удали ключ подключения из текста перед сохранением.')}
        </p>
      ) : (
        file.sensitive && (
          <p role="alert" className="text-sm font-medium">
            {tr('В тексте могут быть пароли или личные ссылки. Они сохранятся без изменений.')}
          </p>
        )
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={saving} onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button
          variant="outline"
          disabled={saving || blocked}
          onClick={(event) => {
            // WebKit does not focus pointer-clicked buttons. Record Copy as
            // the fallback's origin before the pending write disables it.
            event.currentTarget.focus({ preventScroll: true })
            void submit('copy')
          }}
        >
          <Copy />
          {tr('Скопировать')}
        </Button>
        <Button disabled={saving || blocked} onClick={() => void submit('save')}>
          {native ? tr('Сохранить') : tr('Скачать')}
        </Button>
      </div>
    </Modal>
  )
}
