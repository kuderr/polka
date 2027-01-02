import { loadedCardTarget, useFullItem } from './useFullItem'
import { referenceAction } from './reference/actions'
import { tr } from './i18n.ts'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Presentation,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  ExternalLink,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  Inbox,
  Layers,
  Network,
  LoaderCircle,
  PenLine,
  Plus,
  ScanText,
  Search,
  SquareCheck,
  Tags,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from './lib/utils'
import { IconButton, Menu, Preview, SourceButton, type Show, type Actions } from './ui'
import { LinkedText } from './Panels'
import { openLink } from './api'
import { offerContext, useDismissContextMenu } from './ContextActions'
import { keepActiveFocus } from './MenuItems'
import { copyPlace } from './copyPlace'
import { shortcutLabel } from './shortcuts'
import { copyMarkdown } from './share'
import type { Draft } from './collect'
import { source, size, moveOrder, cmdKey, dropped, type Item, type Folder, type Step } from './model'
import type { Store } from './useLibrary'
import { cardShareActions, copyMenu, moreCardActions } from './CardShare'
import { shareCards } from './share/actions'
import { TagSummary, TagChips, TagFilterButton } from './TagControls'
import { filteringTags, matchTags, noTagFilter, tagIndex, type TagFilter } from './tags'
export type Props = { s: Store; show: Show }
import { shortDate, fullDate, type Sort } from './shelf'
import { acceptsMaterials, beginDrag, dragKind, dragIds } from './drag'
import { MotionGrid } from './Motion'
import { useCardWindow } from './useCardWindow'
import { StudyKey, useStudyKeys } from './StudyKeys'
import { imageOnly } from './imageMetrics'
import './gallery.css'
import type { Shelf } from './useShelf'
export function FolderBar({
  s,
  show,
  folders,
  addDrafts,
}: {
  s: Store
  show: Show
  folders: Folder[]
  addDrafts: (files: Draft[], folder: number) => void
}) {
  const [over, setOver] = useState(0)
  const [more, setMore] = useState(false)
  const parent = s.place.type === 'folder' ? s.place.id : 0
  useEffect(() => setMore(false), [parent])
  if (!['folder', 'all'].includes(s.place.type)) return null
  const kids = folders.filter((f) => f.parent === parent)
  if (!kids.length && !s.lib.items.length) return null
  return (
    <div className="folder-bar">
      {(more ? kids : kids.slice(0, 8)).map((f) => (
        <Button
          variant="outline"
          className={cn('folder-button shadow-none', over === f.id && 'over')}
          key={f.id}
          onClick={() => s.go({ type: 'folder', id: f.id })}
          onContextMenu={(e) => {
            const place = { type: 'folder' as const, id: f.id }
            offerContext(e, [
              { name: tr('Открыть'), icon: <FolderIcon />, on: () => s.go(place) },
              {
                name: tr('Создать подпапку'),
                icon: <FolderPlus />,
                on: () => show({ type: 'folder', parent: f.id }),
              },
              {
                name: tr('Переименовать или перенести'),
                icon: <PenLine />,
                on: (focusOrigin) => show({ type: 'folder', parent: f.parent, folder: f, focusOrigin }),
              },
              {
                name: tr('Скопировать как Markdown'),
                icon: <Copy />,
                on: () => void copyPlace(s.lib, place),
              },
              'line',
              {
                name: tr('Удалить папку'),
                icon: <Trash2 />,
                warn: true,
                on: () => show({ type: 'deleteFolder', id: f.id }),
              },
            ])
          }}
          onDragOver={(e) => {
            if (acceptsMaterials(e.dataTransfer)) {
              e.preventDefault()
              e.stopPropagation()
              setOver(f.id)
            }
          }}
          onDragLeave={() => setOver(0)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setOver(0)
            const ids = dragIds(e.dataTransfer)
            if (ids.length) void s.move(ids, f.id)
            else if (!dragKind(e.dataTransfer)) {
              const data = dropped(e.dataTransfer)
              if (data.length) addDrafts(data, f.id)
            }
          }}
        >
          <FolderIcon />
          <span className="truncate">{f.name}</span>
        </Button>
      ))}
      {kids.length > 8 && (
        <Button variant="ghost" onClick={() => setMore(!more)}>
          {more ? tr('Свернуть') : tr('Ещё {count}', { count: kids.length - 8 })}
        </Button>
      )}
      <Button
        aria-label={parent ? tr('Новая подпапка') : tr('Новый проект')}
        className="folder-button text-muted-foreground shadow-none"
        variant="outline"
        onClick={() => show({ type: 'folder', parent })}
      >
        <Plus />
        {!kids.length && (parent ? tr('Подпапка') : tr('Проект'))}
      </Button>
    </div>
  )
}
export function Empty({ s, show, searching = false }: { s: Store; show: Show; searching?: boolean }) {
  const t = s.place.type
  if (searching || t === 'trash')
    return (
      <div className="empty small-empty">
        {searching ? <Search /> : <Trash2 />}
        <h2>{searching ? tr('Ничего не найдено') : tr('Корзина пуста')}</h2>
        {searching && (
          <Button variant="outline" onClick={() => s.search('')}>
            {tr('Сбросить поиск')}
          </Button>
        )}
      </div>
    )
  const start = t === 'all' && !s.lib.folders.length && !s.lib.items.length,
    plan = t === 'plan'
  return (
    <div className="empty">
      {start ? (
        <div className="samples" aria-hidden="true">
          <div className="sample">
            <img src="/examples/morning.jpg" />
          </div>
          <div className="sample">
            <div className="note-symbol">
              <PenLine />
              <i />
              <i />
              <i />
            </div>
          </div>
          <div className="sample">
            <img src="/examples/forest.jpg" />
          </div>
        </div>
      ) : plan ? (
        <ClipboardList />
      ) : t === 'inbox' ? (
        <Inbox />
      ) : (
        <FolderIcon />
      )}
      <h2>
        {start
          ? tr('Что будем изучать?')
          : plan
            ? tr('Список пока пуст')
            : t === 'inbox'
              ? tr('Во входящих пока пусто')
              : tr('Добавь первый материал')}
      </h2>
      <p>
        {plan
          ? tr('Выбери материалы на полке или добавь новые.')
          : tr('Вставь ссылку или скриншот через {keys}. Можно просто перетащить файлы сюда.', {
              keys: cmdKey() + ' + V',
            })}
      </p>
      <div className="flex items-center justify-center flex-wrap gap-2">
        <Button onClick={() => show({ type: 'add' })}>
          <Plus />
          {tr('Добавить')}
        </Button>
        {plan ? (
          <Button variant="outline" onClick={() => show({ type: 'pickItems' })}>
            {tr('Выбрать с полки')}
          </Button>
        ) : (
          t !== 'inbox' && (
            <Button variant="outline" onClick={() => show({ type: 'folder', parent: s.place.id })}>
              <FolderPlus />
              {t === 'folder' ? tr('Подпапка') : tr('Создать проект')}
            </Button>
          )
        )}
      </div>
      {start && (
        <Button variant="ghost" size="sm" className="demo-btn" disabled={s.openingDemo} onClick={s.example}>
          {s.openingDemo ? <LoaderCircle className="animate-spin" /> : <Layers />}
          {tr('Попробовать на примере Unreal Engine')}
        </Button>
      )}
    </div>
  )
}
export function Selection({ s, show, shelf }: Props & { shelf: Shelf }) {
  const ids = shelf.ids
  const arr = ids.filter((id) => s.selected.has(id)),
    share = shareCards(s, arr),
    trash = s.place.type === 'trash'
  return (
    <div className="selection shelf-selection">
      <span>{tr('Выбрано {count}', { count: arr.length })}</span>
      <Button
        variant="ghost"
        size="sm"
        disabled={shelf.searchPending || !!shelf.searchError}
        onClick={() => s.select(new Set(ids))}
      >
        {tr('Все')}
      </Button>
      {trash ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => s.trash(arr, false)}>
            <Undo2 />
            {tr('Вернуть')}
          </Button>
          <IconButton label={tr('Удалить навсегда')} onClick={() => show({ type: 'remove', ids: arr })}>
            <Trash2 />
          </IconButton>
        </>
      ) : (
        <>
          {shelf.canPlaceOnBoard && (
            <IconButton
              className="placement-trigger"
              label={tr('На доску')}
              onClick={(origin) => shelf.toBoard(arr, origin)}
            >
              <Presentation />
            </IconButton>
          )}
          {!!s.lib.tags && (
            <IconButton label={tr('Теги')} onClick={() => show({ type: 'tags', ids: arr })}>
              <Tags />
            </IconButton>
          )}
          <IconButton label={tr('В список')} onClick={() => show({ type: 'pickPlan', ids: arr })}>
            <ClipboardList />
          </IconButton>
          <IconButton label={tr('Переместить')} onClick={() => show({ type: 'move', ids: arr })}>
            <FolderInput />
          </IconButton>
          <IconButton label={share.name} onClick={() => share.on()}>
            {share.icon}
          </IconButton>
          <IconButton
            label={tr('Скопировать как Markdown')}
            onClick={() => void copyMarkdown(shelf.grid.filter((item) => s.selected.has(item.id)))}
          >
            <Copy />
          </IconButton>
          <IconButton label={tr('В корзину')} onClick={() => s.trash(arr)}>
            <Trash2 />
          </IconButton>
        </>
      )}
      <IconButton label={tr('Снять выделение')} onClick={() => s.select(new Set())}>
        <X />
      </IconButton>
    </div>
  )
}
type Controls = {
  today: Set<number>
  group: number[]
  groupToday: boolean
  groupFirst: boolean
  shelf: Shelf
  keyboard: (event: KeyboardEvent<HTMLButtonElement>, id: number) => void
  forget: () => void
  over: (event: DragEvent<HTMLElement>, id: number) => void
  drop: (event: DragEvent<HTMLElement>, id: number) => void
}
function Card({
  i,
  s,
  show,
  list,
  controls,
  box,
}: Props & { i: Item; list: boolean; controls: Controls; box?: CSSProperties }) {
  const { shelf, keyboard, forget, over, drop } = controls
  const photo = shelf.mode === 'gallery' && imageOnly(i)
  const imageLabel = shelf.imageHits?.has(i.id) && (
    <span className="on-image" id={'card-image-' + i.id}>
      <ScanText className="size-3.5 shrink-0" />
      {tr('На снимке')}
    </span>
  )
  const id = i.id,
    selected = s.selected.has(id),
    ids = selected && s.selected.size > 1 ? controls.group : [id]
  const [menu, setMenu] = useState(false)
  const owner = useRef<HTMLElement>(null)
  const closeTargets = useRef<(HTMLElement | null)[]>([])
  function restoreMenuFocus(event: Event) {
    keepActiveFocus(event)
    const target = closeTargets.current.find((node) => node?.isConnected)
    closeTargets.current = []
    if (!target || event.defaultPrevented) return
    event.preventDefault()
    target.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const card = owner.current
    return () => {
      // If another client removes a target, never switch an open group menu
      // to the commands for the surviving card under the pointer.
      if (!card?.matches('.options-open,[data-context-open]')) return
      // Capture neighbors before the row leaves the DOM. The menu portal can
      // still own focus on the next frame, so wait for its close autofocus.
      closeTargets.current = [card, card.nextElementSibling, card.previousElementSibling].map(
        (node) => node?.querySelector<HTMLElement>('.material-body') ?? null
      )
      if (card.classList.contains('options-open'))
        closeTargets.current.unshift(card.querySelector<HTMLElement>('.item-actions [aria-haspopup=menu]'))
      setMenu(false)
    }
  }, [ids.length])
  const dragNote = useRef<{ source: Item; full?: Item; started?: boolean }>(undefined)
  function prepareDragNote() {
    const record = dragNote.current
    if (!record || record.started || record.source !== i) return
    record.started = true
    void s.api.fullItem(i).then(
      (full) => {
        if (dragNote.current === record) record.full = full
      },
      () => {}
    )
  }
  const single = ids.length === 1
  const shortcutApplies = selected || !s.selected.size
  const inPlan = single ? controls.today.has(i.id) : controls.groupToday
  const details = () => show({ type: 'detail', id })
  const extra: Actions = [
    { name: tr('В другой список'), icon: <Plus />, on: () => show({ type: 'pickPlan', ids }) },
    shelf.canArrange &&
      (single ? id !== shelf.ids[0] : !controls.groupFirst) && {
        name: tr('В начало'),
        icon: <ArrowUpToLine />,
        on: () => shelf.arrange(ids, shelf.ids[0], false),
      },
    {
      name: selected ? tr('Снять выделение') : tr('Выбрать'),
      shortcut: single ? shortcutLabel('shelfSelect', tr('Пробел')) : undefined,
      icon: <SquareCheck />,
      on: () => (single ? shelf.mark(id) : s.select(new Set())),
    },
  ]
  const items: Actions = i.trashed
    ? [
        { name: tr('Восстановить'), icon: <Undo2 />, on: () => void s.trash(ids, false) },
        {
          name: tr('Удалить навсегда'),
          warn: true,
          icon: <Trash2 />,
          on: () => show({ type: 'remove', ids }),
        },
      ]
    : [
        single &&
          !!i.url && {
            name: tr('Открыть источник'),
            icon: <ExternalLink />,
            on: () => void s.run(() => openLink(i.url)),
          },
        single && {
          name: tr('Открыть карточку'),
          shortcut: shortcutLabel('openItem', 'Enter'),
          icon: <PenLine />,
          on: details,
        },
        single && referenceAction(s, 'item', id),
        'line',
        {
          name: inPlan ? tr('Убрать из «На сегодня»') : tr('На сегодня'),
          shortcut: !inPlan && shortcutApplies ? shortcutLabel('shelfToday') : undefined,
          icon: <ClipboardList />,
          on: () => (inPlan ? void s.run(() => s.rpc('removeSteps', { plan: 1, ids })) : void s.addPlan(ids)),
        },
        shelf.canPlaceOnBoard && {
          name: tr('На доску'),
          icon: <Presentation />,
          on: (origin) => shelf.toBoard(ids, origin, id),
        },
        {
          name: tr('Переместить'),
          shortcut: shortcutApplies ? shortcutLabel('shelfMove') : undefined,
          icon: <FolderInput />,
          on: () => show({ type: 'move', ids }),
        },
        !!s.lib.tags && {
          name: tr('Теги'),
          icon: <Tags />,
          shortcut: shortcutApplies ? shortcutLabel('tags') : undefined,
          on: () => show({ type: 'tags', ids }),
        },
        'line',
        !single && shareCards(s, ids),
        single
          ? copyMenu(s, i, undefined, selected ? shortcutLabel('markdown') : undefined)
          : {
              name: tr('Скопировать как Markdown'),
              shortcut: selected ? shortcutLabel('markdown') : undefined,
              icon: <Copy />,
              on: () => void copyMarkdown(shelf.grid.filter((item) => s.selected.has(item.id))),
            },
        ...(single ? [moreCardActions(() => show({ type: 'uses', id }), extra)] : extra),
        'line',
        {
          name: tr('В корзину'),
          shortcut: selected ? shortcutLabel('remove') : undefined,
          icon: <Trash2 />,
          on: () => void s.trash(ids),
          warn: true,
        },
      ]
  return (
    <article
      ref={owner}
      className={cn(
        'material group',
        selected && 'selected',
        s.selected.size > 0 && 'choosing',
        menu && 'options-open'
      )}
      onContextMenu={(e) => offerContext(e, items, restoreMenuFocus)}
      data-itemid={id}
      style={box}
      onDragOver={(e) => over(e, id)}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) forget()
      }}
      onDrop={(e) => drop(e, id)}
    >
      <div
        className="material-surface"
        draggable={!i.trashed}
        onPointerDown={(e) => {
          dragNote.current = undefined
          if (e.button !== 0 || !i.bodyPartial || i.url || i.trashed) return
          dragNote.current = { source: i }
          // Selecting results needs no body. A drag can still prepare the
          // complete text as soon as the pointer moves with its button down.
          if (s.query && (e.ctrlKey || e.metaKey || e.shiftKey || s.selected.size)) return
          prepareDragNote()
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) prepareDragNote()
        }}
        onPointerUp={() => {
          // A slow click can finish preparing the drag payload before the
          // dialog opens. Let this click take it, then drop any unused copy.
          const press = dragNote.current
          if (press)
            setTimeout(() => {
              if (dragNote.current === press) dragNote.current = undefined
            }, 0)
        }}
        onPointerCancel={() => {
          dragNote.current = undefined
        }}
        onDragStart={(e) => {
          const root = e.currentTarget.closest('article')
          e.dataTransfer.effectAllowed = 'copyMove'
          const drag = beginDrag(e, 'items', ids)
          document.body.classList.add('item-dragging')
          const frame = requestAnimationFrame(() => root?.classList.add('carrying'))
          drag.addEventListener(
            'abort',
            () => {
              cancelAnimationFrame(frame)
              root?.classList.remove('carrying')
              document.body.classList.remove('item-dragging')
              forget()
            },
            { once: true }
          )
          // Browser drag data is synchronous. Never export a partial document.
          const text = i.bodyPartial
            ? dragNote.current?.source === i
              ? dragNote.current.full?.body
              : undefined
            : i.body
          e.dataTransfer.setData('text/plain', i.url || text || i.title)
          dragNote.current = undefined
        }}
      >
        <Preview api={s.api} it={i} small={list} adaptive={shelf.mode !== 'gallery'} />
        {photo && !!i.tagIds?.length && <TagSummary item={i} tags={s.lib.tags} />}
        {photo && imageLabel}
        {!photo && (
          <span className="caption">
            <span className="mat-title" id={'card-title-' + id}>
              {i.title}
            </span>
            <span className="mat-source" id={'card-source-' + id}>
              {imageLabel || <span>{source(i)}</span>}
              {!!i.tagIds?.length && <TagSummary item={i} tags={s.lib.tags} />}
            </span>
          </span>
        )}
        {list && (
          <>
            <span className="list-folder">
              {s.lib.folders.find((f) => f.id === i.folder)?.name || tr('Входящие')}
            </span>
            <span className="list-size">{i.size ? size(i.size) : '—'}</span>
            <time
              className="list-date"
              title={tr('Добавлено {date} · Изменено {updated}', {
                date: fullDate(i.created),
                updated: fullDate(i.updated),
              })}
            >
              {shortDate(shelf.sort === 'updated' ? i.updated : i.created)}
            </time>
          </>
        )}
        <button
          className="material-body"
          aria-label={photo ? i.title || i.filename || tr('Изображение') : undefined}
          aria-labelledby={photo ? undefined : 'card-title-' + id}
          aria-describedby={photo ? (imageLabel ? 'card-image-' + id : undefined) : 'card-source-' + id}
          title={i.title}
          onKeyDown={(e) => keyboard(e, id)}
          onClick={(e) => {
            const press = dragNote.current
            dragNote.current = undefined
            if (e.ctrlKey || e.metaKey || e.shiftKey || s.selected.size)
              shelf.mark(id, e.ctrlKey || e.metaKey, e.shiftKey)
            else if (e.detail && press?.source === i && press.full)
              show(loadedCardTarget(s.api, i, press.full))
            else details()
          }}
        />
      </div>
      <div className="item-actions">
        {i.url && !i.trashed && !s.selected.size && (
          <IconButton
            className="size-8"
            label={tr('Открыть источник')}
            onClick={() => void s.run(() => openLink(i.url))}
          >
            <ExternalLink />
          </IconButton>
        )}
        <Menu
          label={tr('Действия ·') + ' ' + i.title}
          items={items}
          open={menu}
          onOpenChange={setMenu}
          onCloseAutoFocus={restoreMenuFocus}
          className="size-8"
        />
      </div>
      {!!s.selected.size && (
        <button
          className="select-card"
          aria-label={tr('Выбрать карточку')}
          aria-pressed={selected}
          onClick={(e) => shelf.mark(id, e.ctrlKey || e.metaKey, e.shiftKey)}
        >
          {selected && <Check />}
        </button>
      )}
    </article>
  )
}
export function Grid({ s, show, shelf, layout }: Props & { shelf: Shelf; layout: string }) {
  const items = shelf.grid,
    list = shelf.mode === 'list',
    ids = shelf.ids
  const last = useRef<HTMLElement | null>(null)
  function forget() {
    if (last.current) delete last.current.dataset.drop
    last.current = null
  }
  useEffect(
    () => () => {
      document.body.classList.remove('item-dragging')
    },
    []
  )
  function keyboard(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      e.defaultPrevented ||
      e.getModifierState('AltGraph')
    )
      return
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      if (!e.repeat) show({ type: 'detail', id })
      return
    }
    const row = e.currentTarget.closest('article')!
    const parent = row.parentElement!
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) {
        shelf.mark(id, e.ctrlKey || e.metaKey, e.shiftKey)
        s.target(id)
      }
      return
    }
    const cols = list || gallery ? 1 : getComputedStyle(parent).gridTemplateColumns.split(' ').length
    const offset: Record<string, number> = {
      ArrowUp: -cols,
      ArrowDown: cols,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -ids.length,
      End: ids.length,
    }
    const by = offset[e.key]
    if (!by) return
    e.preventDefault()
    const current = ids.indexOf(id)
    const index =
      gallery && (e.key === 'ArrowUp' || e.key === 'ArrowDown')
        ? gallery.neighbor(current, by)
        : Math.max(0, Math.min(ids.length - 1, current + by))
    const target = ids[index]
    if (e.altKey && shelf.canArrange) {
      const moving = s.selected.has(id) ? [...s.selected] : [id]
      shelf.arrange(moving, target, by > 0)
      s.target(id)
      return
    }
    shelf.focusCard(target, e.shiftKey ? id : 0, e.ctrlKey || e.metaKey)
  }
  const after = (e: DragEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return list ? e.clientY >= rect.top + rect.height / 2 : e.clientX >= rect.left + rect.width / 2
  }
  function over(e: DragEvent<HTMLElement>, _id: number) {
    if (dragKind(e.dataTransfer) !== 'items') return
    e.stopPropagation()
    if (!shelf.canArrange || e.currentTarget.classList.contains('carrying')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (last.current !== e.currentTarget) {
      forget()
      last.current = e.currentTarget
    }
    const pos = after(e) ? 'after' : 'before'
    if (last.current.dataset.drop !== pos) last.current.dataset.drop = pos
  }
  function drop(e: DragEvent<HTMLElement>, id: number) {
    if (dragKind(e.dataTransfer) !== 'items') return
    e.preventDefault()
    e.stopPropagation()
    forget()
    const moving = dragIds(e.dataTransfer)
    shelf.arrange(moving, id, after(e))
  }
  const today = useMemo(
    () => new Set(s.lib.steps.filter((step) => step.plan === 1).map((step) => step.item)),
    [s.lib.steps]
  )
  const group = useMemo(
    () => (s.selected.size ? ids.filter((id) => s.selected.has(id)) : []),
    [s.selected, ids]
  )
  // The menu holds its original selection and Select All action even when
  // the trigger survives a collection refresh.
  useDismissContextMenu((shelf.collections.pending ? 'checking' : '') + group.length)
  const controls = {
    today,
    shelf,
    keyboard,
    forget,
    over,
    drop,
    group,
    groupToday: group.every((id) => today.has(id)),
    groupFirst: s.selected.has(ids[0]),
  }
  function heading(name: string, a: Sort, b: Sort = a) {
    const sorted = shelf.sort === a || shelf.sort === b
    return (
      <button aria-pressed={sorted} onClick={() => shelf.chooseSort(shelf.sort === a ? b : a)}>
        {name}
        {sorted && (shelf.sort === 'title' || shelf.sort === 'old' ? <ArrowUp /> : <ArrowDown />)}
      </button>
    )
  }
  const location =
    s.place.type +
    '-' +
    s.place.id +
    '-' +
    s.query +
    '-' +
    (shelf.showingResults ? shelf.searchScope : '') +
    '-' +
    shelf.kind +
    '-' +
    shelf.showFolders +
    '-' +
    shelf.tagFilter.mode +
    '-' +
    shelf.tagFilter.ids.join(',')
  const { grid, start, end, viewport, gallery } = useCardWindow(
    ids,
    list,
    layout,
    location,
    s.targetItem,
    s.target,
    shelf.mode === 'gallery' ? items : undefined,
    shelf.density,
    shelf.scroll
  )
  const visible = useMemo(() => (viewport ? items.slice(start, end) : items), [items, start, end, !!viewport])
  const empty = !items.length
  const index = !shelf.isTrash && s.query ? s.imageText : undefined
  const processed = index?.scans?.size ?? 0
  return (
    <>
      {index && processed < index.total ? (
        <p role="status" className="muted flex items-center gap-2 pb-3 tabular-nums">
          <ScanText className="size-4" />
          {tr('Распознаём на этом Mac…')}{' '}
          {tr('Обработано {count} из {total}', { count: processed, total: index.total })}
        </p>
      ) : empty && shelf.hasTagFilter ? (
        <div className="empty small-empty">
          <h2>{tr('Ничего не найдено')}</h2>
          <Button variant="outline" onClick={() => shelf.filterTags(noTagFilter)}>
            {tr('Сбросить фильтр по тегам')}
          </Button>
        </div>
      ) : (
        empty && !shelf.showFolders && <Empty s={s} show={show} searching={shelf.showingResults} />
      )}
      {list && !empty && (
        <div className="list-head">
          <span className="list-title">{heading(tr('Название'), 'title', 'reverse')}</span>
          <span className="list-folder">{tr('Папка')}</span>
          <span className="list-size">{heading(tr('Размер'), 'size')}</span>
          <span className="list-date">
            {shelf.sort === 'updated'
              ? heading(tr('Изменено'), 'updated', 'recent')
              : heading(tr('Добавлено'), 'recent', 'old')}
          </span>
        </div>
      )}
      <MotionGrid
        list={list}
        gallery={shelf.mode === 'gallery'}
        gap={gallery?.gap}
        ref={grid}
        viewport={viewport}
        layout={layout}
        location={location}
        items={visible}
      >
        {visible.map((i, k) => (
          <Card key={i.id} {...{ i, s, show, list, controls }} box={gallery?.box(k + start, start)} />
        ))}
      </MotionGrid>
      {!!group.length && group.length === s.selected.size && <Selection s={s} show={show} shelf={shelf} />}
    </>
  )
}
export function Study({ s, show, onCurrent }: Props & { onCurrent: (item: number) => void }) {
  const { lib, place } = s,
    plan = place.id
  const steps = useMemo(() => lib.steps.filter((st) => st.plan === plan), [lib.steps, plan])
  const mapping = useMemo(() => {
    const wanted = new Set(steps.map((st) => st.item))
    const result = new Map<number, Item>()
    for (const item of lib.items) {
      if (result.size === wanted.size) break
      if (!item.trashed && wanted.has(item.id)) result.set(item.id, item)
    }
    return result
  }, [lib.items, steps])
  const generation = lib.generation ?? lib.identity
  const [pickedFilter, setFilter] = useState<{ generation?: string; value: TagFilter }>()
  const filter = pickedFilter && pickedFilter.generation === generation ? pickedFilter.value : noTagFilter
  const tagFilter = { ...filter, ids: filter.ids.filter((id) => tagIndex(lib.tags).byId.has(id)) }
  const changeFilter = (value: TagFilter) => setFilter({ generation, value })
  const matches = matchTags(tagFilter, lib.tags)
  const available = steps.filter((st) => mapping.has(st.item))
  const visible = filteringTags(tagFilter)
    ? available.filter((st) => matches(mapping.get(st.item)!))
    : available
  const left = available.filter((v) => !v.done).length
  const queueHeading = (
    <div className="flex flex-wrap gap-1 justify-between items-center muted px-2 mb-2">
      <span>
        {filteringTags(tagFilter)
          ? tr('{index} из {total}', { index: visible.length, total: available.length })
          : tr('Порядок изучения')}
      </span>
      <TagFilterButton
        tags={lib.tags}
        items={available.map((st) => mapping.get(st.item)!)}
        value={tagFilter}
        onChange={changeFilter}
      />
      <span>{left ? tr('Осталось {count}', { count: left }) : tr('Всё изучено')}</span>
    </div>
  )
  const [pick, set] = useState<number>()
  useEffect(() => {
    if (s.targetItem) {
      setFilter(undefined)
      set(s.targetItem)
      s.target(0)
    }
  }, [s.targetItem])
  const current = visible.find((v) => v.item === pick) ?? visible.find((v) => !v.done) ?? visible.at(-1)
  useEffect(() => {
    if (current && !current.done && !s.targetItem) onCurrent(current.item)
  }, [current?.item, current?.done, s.targetItem, onCurrent])
  const side = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const column = side.current
    const active = column?.querySelector<HTMLElement>('.study-row.active')
    if (!column || !active) return
    // Keep keyboard focus with the lesson after completing a step from the queue.
    if (column.querySelector('[data-study-item]:focus'))
      active.querySelector<HTMLElement>('[data-study-item]')?.focus()
    if (column.scrollHeight > column.clientHeight) {
      const top = active.offsetTop,
        end = top + active.offsetHeight
      if (top < column.scrollTop) column.scrollTop = top
      else if (end > column.scrollTop + column.clientHeight) column.scrollTop = end - column.clientHeight
    }
  }, [current?.item, current?.position])
  function chooseStep(id: number) {
    set(id)
    window.scrollTo({ top: 0 })
  }
  useStudyKeys(visible, current, chooseStep, done, show, !!lib.tags)
  const full = useFullItem(s.api, current ? mapping.get(current.item) : undefined)
  if (!current)
    return filteringTags(tagFilter) ? (
      <div className="study">
        <div className="empty small-empty">
          <h2>{tr('Ничего не найдено')}</h2>
          <Button variant="outline" onClick={() => changeFilter(noTagFilter)}>
            {tr('Сбросить фильтр по тегам')}
          </Button>
        </div>
        <div className="study-side" ref={side}>
          {queueHeading}
        </div>
      </div>
    ) : (
      <Empty s={s} show={show} />
    )
  const item = mapping.get(current.item)!
  const index = visible.indexOf(current)
  function done(st: Step) {
    void s.run(
      () => s.rpc('done', { plan, id: st.item, done: !st.done }),
      () => {
        if (st.item === current?.item && !st.done) {
          const next =
            visible.find((v) => !v.done && v.position > st.position) ??
            visible.find((v) => !v.done && v.item !== st.item)
          chooseStep(next?.item ?? st.item)
        }
      }
    )
  }
  function reorder(from: number, to: number) {
    if (from === to || !visible.some((v) => v.item === from)) return
    // Reorder only the slots shown in the queue. Hidden and trashed lessons keep their positions.
    const order = moveOrder(
      visible.map((v) => v.item),
      from,
      to
    )
    const shown = new Set(order)
    let index = 0
    const ids = steps.map((v) => (shown.has(v.item) ? order[index++] : v.item))
    void s.run(() => s.rpc('order', { plan, ids }))
  }
  function stepActions(step: Step, i: Item, k: number): Actions {
    return [
      !!i.url && {
        name: tr('Открыть источник'),
        icon: <ExternalLink />,
        on: () => void s.run(() => openLink(i.url)),
      },
      {
        name: tr('Открыть карточку'),
        icon: <PenLine />,
        shortcut: step === current ? shortcutLabel('openItem') : undefined,
        on: () => show({ type: 'detail', id: i.id }),
      },
      referenceAction(s, 'item', i.id),
      { name: tr('Где используется'), icon: <Network />, on: () => show({ type: 'uses', id: i.id }) },
      !!lib.tags && {
        name: tr('Теги'),
        icon: <Tags />,
        on: () => show({ type: 'tags', ids: [i.id] }),
        shortcut: step === current ? shortcutLabel('tags') : undefined,
      },
      shareCards(s, [i.id]),
      ...cardShareActions(s, i),
      'line',
      {
        name: step.done ? tr('Вернуть к изучению') : tr('Изучено'),
        icon: step.done ? <Undo2 /> : <Check />,
        shortcut: step === current ? shortcutLabel('markDone') : undefined,
        on: () => done(step),
      },

      {
        name: tr('Выше'),
        icon: <ChevronUp />,
        disabled: k === 0,
        on: () => reorder(i.id, visible[k - 1].item),
      },
      {
        name: tr('Ниже'),
        icon: <ChevronDown />,
        disabled: k === visible.length - 1,
        on: () => reorder(i.id, visible[k + 1].item),
      },
      {
        name: tr('Убрать из списка'),
        icon: <X />,
        on: () => void s.run(() => s.rpc('removeSteps', { plan, ids: [i.id] })),
      },
    ]
  }
  return (
    <div className="study">
      <div className="study-main" onContextMenu={(e) => offerContext(e, stepActions(current, item, index))}>
        {(item.cover || !item.body) && (
          <button
            aria-label={tr('Открыть карточку')}
            className="study-cover"
            onClick={() => show({ type: 'detail', id: item.id })}
          >
            <Preview it={item} api={s.api} large />
          </button>
        )}
        <div className="flex items-center gap-1">
          <span className="muted min-w-0 flex-1 truncate" title={item.url}>
            {source(item)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={tr('Предыдущий шаг')}
            title={tr('Предыдущий шаг')}
            disabled={index === 0}
            onClick={() => chooseStep(visible[index - 1].item)}
          >
            <ChevronUp />
            <StudyKey action="previousItem" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={tr('Следующий шаг')}
            title={tr('Следующий шаг')}
            disabled={index === visible.length - 1}
            onClick={() => chooseStep(visible[index + 1].item)}
          >
            <ChevronDown />
            <StudyKey action="nextItem" />
          </Button>
        </div>
        <h2>{item.title}</h2>
        <TagChips
          tags={lib.tags}
          item={item}
          onSelect={(tag) => changeFilter({ mode: 'any', ids: [tag.id] })}
        />
        <div className="flex gap-2 items-center flex-wrap">
          <SourceButton item={item} />
          <Button variant={item.url ? 'outline' : 'default'} onClick={() => done(current)}>
            {current.done ? (
              <>
                <Undo2 />
                {tr('Вернуть к изучению')}
              </>
            ) : (
              <>
                <Check />
                {tr('Изучено')}
              </>
            )}
            <StudyKey action="markDone" />
          </Button>
          <Button variant="ghost" onClick={() => show({ type: 'detail', id: item.id })}>
            {item.attachment ? tr('Файл') : tr('Карточка')}
            <StudyKey action="openItem" />
          </Button>
        </div>
        {item.body && (
          <div key={item.id} tabIndex={0} className="study-text">
            {full.item ? (
              <LinkedText text={full.item.body} />
            ) : full.error ? (
              <div role="alert">
                {full.error}{' '}
                <Button size="sm" onClick={full.retry}>
                  {tr('Повторить')}
                </Button>
              </div>
            ) : (
              <span role="status">{tr('Загружаю заметку…')}</span>
            )}
          </div>
        )}
        {item.description && <p className="text-sm text-muted-foreground line-clamp-4">{item.description}</p>}
      </div>
      <div className="study-side" ref={side}>
        {queueHeading}
        {visible.map((step, k) => {
          const i = mapping.get(step.item)!
          const rowActions = stepActions(step, i, k)
          return (
            <div
              className={cn('study-row', step.done && 'done', current.item === i.id && 'active')}
              key={i.id}
              onContextMenu={(e) => offerContext(e, rowActions)}
              draggable
              onDragOver={(e) => e.preventDefault()}
              onDragStart={(e) => beginDrag(e, 'step', [i.id])}
              onDrop={(e) => {
                e.stopPropagation()
                e.preventDefault()
                const [n] = dragIds(e.dataTransfer, 'step')
                if (n) reorder(n, i.id)
              }}
            >
              <Checkbox
                className="rounded-full size-5"
                aria-label={tr('Изучено ·') + ' ' + i.title}
                checked={!!step.done}
                onCheckedChange={() => done(step)}
              />
              <button
                className="flex-1 text-left py-2 min-w-0"
                data-study-item={i.id}
                aria-current={current.item === i.id ? 'step' : undefined}
                onClick={() => chooseStep(i.id)}
              >
                <span className="mat-title">{i.title}</span>
                <span className="mat-source">
                  <span>{source(i)}</span>
                  <TagSummary tags={lib.tags} item={i} />
                </span>
              </button>
              <Menu className="size-7" label={tr('Изменить шаг ·') + ' ' + i.title} items={rowActions} />
            </div>
          )
        })}
        <Button
          className="mt-2 text-muted-foreground"
          variant="ghost"
          onClick={() => show({ type: 'pickItems' })}
        >
          <Plus />
          {tr('Выбрать с полки')}
        </Button>
      </div>
    </div>
  )
}
