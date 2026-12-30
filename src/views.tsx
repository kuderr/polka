import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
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
  LoaderCircle,
  PenLine,
  Plus,
  Search,
  SquareCheck,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from './lib/utils'
import { IconButton, Menu, Preview, SourceButton, type Show, type Actions } from './ui'
import { LinkedText } from './Panels'
import { copy, openLink } from './api'
import type { Draft } from './collect'
import { source, size, moveOrder, cmdKey, dropped, type Item, type Folder, type Step } from './model'
import type { Store } from './useLibrary'
import { toast } from 'sonner'
export type Props = { s: Store; show: Show }
import { range, shortDate, fullDate, type Sort } from './shelf'
import { acceptsMaterials, beginDrag, dragKind, dragIds } from './drag'
import { MotionGrid } from './Motion'
import type { Shelf } from './useShelf'
function toggle(s: Store, id: number) {
  const n = new Set(s.selected)
  if (n.has(id)) n.delete(id)
  else n.add(id)
  s.select(n)
}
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
  if (!['folder', 'all'].includes(s.place.type) || s.query.trim()) return null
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
          {more ? 'Свернуть' : 'Ещё ' + (kids.length - 8)}
        </Button>
      )}
      <Button
        aria-label={parent ? 'Новая подпапка' : 'Новый проект'}
        className="folder-button text-muted-foreground shadow-none"
        variant="outline"
        onClick={() => show({ type: 'folder', parent })}
      >
        <Plus />
        {!kids.length && (parent ? 'Подпапка' : 'Проект')}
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
        <h2>{searching ? 'Ничего не найдено' : 'Корзина пуста'}</h2>
        {searching && (
          <Button variant="outline" onClick={() => s.search('')}>
            Сбросить поиск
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
          ? 'Что будем изучать?'
          : plan
            ? 'Список пока пуст'
            : t === 'inbox'
              ? 'Во входящих пока пусто'
              : 'Добавь первый материал'}
      </h2>
      <p>
        {plan
          ? 'Выбери материалы на полке или добавь новые.'
          : 'Вставь ссылку или скриншот через ' + cmdKey() + ' + V. Можно просто перетащить файлы сюда.'}
      </p>
      <div className="flex items-center justify-center flex-wrap gap-2">
        <Button onClick={() => show({ type: 'add' })}>
          <Plus />
          Добавить
        </Button>
        {plan ? (
          <Button variant="outline" onClick={() => show({ type: 'pickItems' })}>
            Выбрать с полки
          </Button>
        ) : (
          t !== 'inbox' && (
            <Button variant="outline" onClick={() => show({ type: 'folder', parent: s.place.id })}>
              <FolderPlus />
              {t === 'folder' ? 'Подпапка' : 'Создать проект'}
            </Button>
          )
        )}
      </div>
      {start && (
        <Button variant="ghost" size="sm" className="demo-btn" disabled={s.openingDemo} onClick={s.example}>
          {s.openingDemo ? <LoaderCircle className="animate-spin" /> : <Layers />}Попробовать на примере
          Unreal Engine
        </Button>
      )}
    </div>
  )
}
export function Selection({ s, show, shelf }: Props & { shelf: Shelf }) {
  const ids = shelf.ids
  const arr = ids.filter((id) => s.selected.has(id)),
    trash = s.place.type === 'trash'
  return (
    <div className="selection shelf-selection">
      <span>Выбрано {arr.length}</span>
      <Button variant="ghost" size="sm" onClick={() => s.select(new Set(ids))}>
        Все
      </Button>
      {trash ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => s.trash(arr, false)}>
            <Undo2 />
            Вернуть
          </Button>
          <IconButton label="Удалить навсегда" onClick={() => show({ type: 'remove', ids: arr })}>
            <Trash2 />
          </IconButton>
        </>
      ) : (
        <>
          {shelf.canBoard && (
            <IconButton label="На доску" onClick={() => shelf.toBoard(arr)}>
              <Presentation />
            </IconButton>
          )}
          <IconButton label="В список" onClick={() => show({ type: 'pickPlan', ids: arr })}>
            <ClipboardList />
          </IconButton>
          <IconButton label="Переместить" onClick={() => show({ type: 'move', ids: arr })}>
            <FolderInput />
          </IconButton>
          <IconButton label="В корзину" onClick={() => s.trash(arr)}>
            <Trash2 />
          </IconButton>
        </>
      )}
      <IconButton label="Снять выделение" onClick={() => s.select(new Set())}>
        <X />
      </IconButton>
    </div>
  )
}
type Controls = {
  group: number[]
  shelf: Shelf
  mark: (id: number, multi: boolean, shift: boolean) => void
  keyboard: (event: KeyboardEvent<HTMLButtonElement>, id: number) => void
  forget: () => void
  over: (event: DragEvent<HTMLElement>, id: number) => void
  drop: (event: DragEvent<HTMLElement>, id: number) => void
}
function Card({ i, s, show, list, controls }: Props & { i: Item; list: boolean; controls: Controls }) {
  const { shelf, mark, keyboard, forget, over, drop } = controls
  const id = i.id,
    selected = s.selected.has(id),
    ids = selected && s.selected.size > 1 ? controls.group : [id]
  const [menu, setMenu] = useState(false)
  const inPlan = s.lib.steps.some((st) => st.item === i.id && st.plan === 1)
  const details = () => show({ type: 'detail', id })
  const items: Actions = i.trashed
    ? [
        { name: 'Восстановить', icon: <Undo2 />, on: () => void s.trash(ids, false) },
        { name: 'Удалить навсегда', warn: true, icon: <Trash2 />, on: () => show({ type: 'remove', ids }) },
      ]
    : [
        !!i.url && {
          name: 'Открыть источник',
          icon: <ExternalLink />,
          on: () => void s.run(() => openLink(i.url)),
        },
        { name: 'Открыть карточку', icon: <PenLine />, on: details },
        !!i.url && {
          name: 'Скопировать ссылку',
          icon: <Copy />,
          on: () =>
            void s.run(
              () => copy(i.url),
              () => toast.success('Скопировано')
            ),
        },
        'line',
        {
          name: inPlan ? 'Убрать из «На сегодня»' : 'На сегодня',
          icon: <ClipboardList />,
          on: () => (inPlan ? void s.run(() => s.rpc('removeSteps', { plan: 1, ids })) : void s.addPlan(ids)),
        },
        shelf.canBoard && { name: 'На доску', icon: <Presentation />, on: () => shelf.toBoard(ids) },
        { name: 'В другой список', icon: <Plus />, on: () => show({ type: 'pickPlan', ids }) },
        { name: 'Переместить', icon: <FolderInput />, on: () => show({ type: 'move', ids }) },
        shelf.canArrange &&
          !ids.includes(shelf.ids[0]) && {
            name: 'В начало',
            icon: <ArrowUpToLine />,
            on: () => shelf.arrange(ids, shelf.ids[0], false),
          },
        {
          name: selected ? 'Снять выделение' : 'Выбрать',
          icon: <SquareCheck />,
          on: () => mark(id, true, false),
        },
        'line',
        { name: 'В корзину', icon: <Trash2 />, on: () => void s.trash(ids), warn: true },
      ]
  return (
    <article
      className={cn(
        'material group',
        selected && 'selected',
        s.selected.size > 0 && 'choosing',
        menu && 'options-open'
      )}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu(true)
      }}
      data-itemid={id}
      onDragOver={(e) => over(e, id)}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) forget()
      }}
      onDrop={(e) => drop(e, id)}
      onDragEnd={forget}
    >
      <div
        className="material-surface"
        draggable={!i.trashed}
        onDragStart={(e) => {
          const root = e.currentTarget.closest('article')
          if (root)
            requestAnimationFrame(() => {
              if (root.matches(':active') || document.body.classList.contains('item-dragging'))
                root.classList.add('carrying')
            })
          document.body.classList.add('item-dragging')
          e.dataTransfer.effectAllowed = 'copyMove'
          beginDrag(e.dataTransfer, 'items', ids)
          e.dataTransfer.setData('text/plain', i.url || i.body || i.title)
        }}
      >
        <Preview api={s.api} it={i} small={list} />
        <span className="caption">
          <span className="mat-title" id={'card-title-' + id}>
            {i.title}
          </span>
          <span className="mat-source" id={'card-source-' + id}>
            {source(i)}
          </span>
        </span>
        {list && (
          <>
            <span className="list-folder">
              {s.lib.folders.find((f) => f.id === i.folder)?.name || 'Входящие'}
            </span>
            <span className="list-size">{i.size ? size(i.size) : '—'}</span>
            <time
              className="list-date"
              title={'Добавлено ' + fullDate(i.created) + ' · Изменено ' + fullDate(i.updated)}
            >
              {shortDate(shelf.sort === 'updated' ? i.updated : i.created)}
            </time>
          </>
        )}
        <button
          className="material-body"
          aria-labelledby={'card-title-' + id}
          aria-describedby={'card-source-' + id}
          title={i.title}
          onKeyDown={(e) => keyboard(e, id)}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || s.selected.size)
              mark(id, e.ctrlKey || e.metaKey, e.shiftKey)
            else details()
          }}
        />
      </div>
      <div className="item-actions">
        {i.url && !i.trashed && !s.selected.size && (
          <IconButton
            className="size-8"
            label="Открыть источник"
            onClick={() => void s.run(() => openLink(i.url))}
          >
            <ExternalLink />
          </IconButton>
        )}
        <Menu
          label={'Действия · ' + i.title}
          items={items}
          open={menu}
          onOpenChange={setMenu}
          className="size-8"
        />
      </div>
      {!!s.selected.size && (
        <button
          className="select-card"
          aria-label="Выбрать карточку"
          aria-pressed={selected}
          onClick={(e) => mark(id, e.ctrlKey || e.metaKey, e.shiftKey)}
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
  const anchor = useRef(0),
    last = useRef<HTMLElement | null>(null)
  function forget() {
    if (last.current) delete last.current.dataset.drop
    last.current = null
  }
  useEffect(() => {
    function stop() {
      forget()
      document.body.classList.remove('item-dragging')
      document.querySelectorAll('.carrying').forEach((el) => el.classList.remove('carrying'))
    }
    window.addEventListener('dragend', stop, true)
    window.addEventListener('drop', stop, true)
    return () => {
      stop()
      window.removeEventListener('dragend', stop, true)
      window.removeEventListener('drop', stop, true)
    }
  }, [])
  function mark(id: number, multi: boolean, shift: boolean) {
    if (shift) {
      if (!anchor.current || !ids.includes(anchor.current))
        anchor.current = s.selected.values().next().value || ids[0]
      s.select(range(ids, anchor.current, id, multi ? s.selected : []))
    } else {
      anchor.current = id
      toggle(s, id)
    }
  }
  function keyboard(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    const row = e.currentTarget.closest('article')!
    const parent = row.parentElement!
    if (e.code === 'Space') {
      e.preventDefault()
      mark(id, e.ctrlKey || e.metaKey, e.shiftKey)
      return
    }
    const cols = list ? 1 : getComputedStyle(parent).gridTemplateColumns.split(' ').length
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
    const index = Math.max(0, Math.min(ids.length - 1, ids.indexOf(id) + by))
    const target = ids[index]
    if (e.altKey && shelf.canArrange) {
      const moving = s.selected.has(id) ? [...s.selected] : [id]
      shelf.arrange(moving, target, by > 0)
      return
    }
    if (!anchor.current) anchor.current = id
    if (e.shiftKey) mark(target, e.ctrlKey || e.metaKey, true)
    else anchor.current = target
    if (index >= amount) limit(index + 60)
    requestAnimationFrame(() =>
      parent.querySelector<HTMLButtonElement>('[data-itemid="' + target + '"] .material-body')?.focus()
    )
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
  const controls = {
    shelf,
    mark,
    keyboard,
    forget,
    over,
    drop,
    group: s.selected.size ? ids.filter((id) => s.selected.has(id)) : [],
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
  const [amount, limit] = useState(60)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    limit(60)
    anchor.current = 0
  }, [s.place, s.query, list])
  useEffect(() => {
    if (!bottom.current || amount >= items.length) return
    const observer = new IntersectionObserver(
      (x) => {
        if (x[0].isIntersecting) limit((n) => n + 60)
      },
      { rootMargin: '500px' }
    )
    observer.observe(bottom.current)
    return () => observer.disconnect()
  }, [amount, items.length])
  const empty = !items.length
  return (
    <>
      {empty && <Empty s={s} show={show} searching={!!s.query} />}
      {list && !empty && (
        <div className="list-head">
          <span className="list-title">{heading('Название', 'title', 'reverse')}</span>
          <span className="list-folder">Папка</span>
          <span className="list-size">{heading('Размер', 'size')}</span>
          <span className="list-date">
            {shelf.sort === 'updated'
              ? heading('Изменено', 'updated', 'recent')
              : heading('Добавлено', 'recent', 'old')}
          </span>
        </div>
      )}
      <MotionGrid
        list={list}
        count={amount}
        layout={layout}
        location={s.place.type + '-' + s.place.id + '-' + s.query + '-' + shelf.kind}
        items={items}
      >
        {items.slice(0, amount).map((i) => (
          <Card key={i.id} {...{ i, s, show, list, controls }} />
        ))}
      </MotionGrid>
      {amount < items.length && (
        <div ref={bottom} className="more">
          <Button variant="ghost" onClick={() => limit((n) => n + 60)}>
            Показать ещё
          </Button>
        </div>
      )}
      {!!s.selected.size && <Selection s={s} show={show} shelf={shelf} />}
    </>
  )
}
export function Study({ s, show }: Props) {
  const { lib, place } = s,
    plan = place.id
  const mapping = useMemo(
    () => new Map(lib.items.filter((i) => !i.trashed).map((i) => [i.id, i])),
    [lib.items]
  )
  const steps = lib.steps.filter((st) => st.plan === plan)
  const visible = steps.filter((st) => mapping.has(st.item))
  const [pick, set] = useState<number>()
  const current = visible.find((v) => v.item === pick) ?? visible.find((v) => !v.done) ?? visible.at(-1)
  const side = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const column = side.current
    const active = column?.querySelector<HTMLElement>('.study-row.active')
    if (!column || !active) return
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
  if (!current) return <Empty s={s} show={show} />
  const item = mapping.get(current.item)!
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
    if (from !== to)
      void s.run(() =>
        s.rpc('order', {
          plan,
          ids: moveOrder(
            steps.map((v) => v.item),
            from,
            to
          ),
        })
      )
  }
  const left = visible.filter((v) => !v.done).length
  return (
    <div className="study">
      <div className="study-main">
        {(item.cover || !item.body) && (
          <button
            aria-label="Открыть карточку"
            className="study-cover"
            onClick={() => show({ type: 'detail', id: item.id })}
          >
            <Preview it={item} api={s.api} large />
          </button>
        )}
        <span className="muted truncate" title={item.url}>
          {source(item)}
        </span>
        <h2>{item.title}</h2>
        <div className="flex gap-2 items-center flex-wrap">
          <SourceButton item={item} />
          <Button variant={item.url ? 'outline' : 'default'} onClick={() => done(current)}>
            {current.done ? (
              <>
                <Undo2 />
                Вернуть к изучению
              </>
            ) : (
              <>
                <Check />
                Изучено
              </>
            )}
          </Button>
          <Button variant="ghost" onClick={() => show({ type: 'detail', id: item.id })}>
            {item.attachment ? 'Файл' : 'Карточка'}
          </Button>
        </div>
        {item.body && (
          <div key={item.id} tabIndex={0} className="study-text">
            <LinkedText text={item.body} />
          </div>
        )}
        {item.description && <p className="text-sm text-muted-foreground line-clamp-4">{item.description}</p>}
      </div>
      <div className="study-side" ref={side}>
        <div className="flex justify-between items-center muted px-2 mb-2">
          <span>Порядок изучения</span>
          <span>{left ? 'Осталось ' + left : 'Всё изучено'}</span>
        </div>
        {visible.map((step, k) => {
          const i = mapping.get(step.item)!
          return (
            <div
              className={cn('study-row', step.done && 'done', current.item === i.id && 'active')}
              key={i.id}
              draggable
              onDragOver={(e) => e.preventDefault()}
              onDragStart={(e) => beginDrag(e.dataTransfer, 'step', [i.id])}
              onDrop={(e) => {
                e.stopPropagation()
                e.preventDefault()
                const [n] = dragIds(e.dataTransfer, 'step')
                if (n) reorder(n, i.id)
              }}
            >
              <Checkbox
                className="rounded-full size-5"
                aria-label={'Изучено · ' + i.title}
                checked={!!step.done}
                onCheckedChange={() => done(step)}
              />
              <button className="flex-1 text-left py-2 min-w-0" onClick={() => chooseStep(i.id)}>
                <span className="mat-title">{i.title}</span>
                <span className="mat-source">{source(i)}</span>
              </button>
              <Menu
                className="size-7"
                label={'Изменить шаг · ' + i.title}
                items={[
                  {
                    name: 'Выше',
                    icon: <ChevronUp />,
                    disabled: k === 0,
                    on: () => reorder(i.id, visible[k - 1].item),
                  },
                  {
                    name: 'Ниже',
                    icon: <ChevronDown />,
                    disabled: k === visible.length - 1,
                    on: () => reorder(i.id, visible[k + 1].item),
                  },
                  {
                    name: 'Убрать из списка',
                    icon: <X />,
                    on: () => void s.run(() => s.rpc('removeSteps', { plan, ids: [i.id] })),
                  },
                ]}
              />
            </div>
          )
        })}
        <Button
          className="mt-2 text-muted-foreground"
          variant="ghost"
          onClick={() => show({ type: 'pickItems' })}
        >
          <Plus />
          Выбрать с полки
        </Button>
      </div>
    </div>
  )
}
