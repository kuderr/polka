import { useBodyQuery } from './useBodyQuery'
import { useSearchResult } from './useSearchResult'
import { cardRow } from './useFullItem'
import { tr } from './i18n.ts'
import { useContext, useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react'
import { Detail } from './Detail'
import { CardScreen } from './CardScreen'
export { LinkedText } from './NoteLink'
import { Check, ClipboardList, Folder, Presentation, ChevronRight, Plus, Inbox, Library } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Settings } from './Settings'
import { TrashBoard } from './TrashBoard'
import { CollectionDialog } from './Collections'
import { BoardPlacement } from './BoardPlacement'
import { moveInTree } from './TreeMove'
import { Capture, CollectPanel } from './Capture'
import { FolderImport } from './folderImport/FolderImport'
import { explain } from './api'
import { tree, descend, source, label, alias } from './model'
import { TagDialog, TagSummary, TagSuggestions } from './TagControls'
import { filterByTagQuery, parseTagQuery } from './tags.ts'
import { DialogOwnerContext } from '@/components/ui/dialog'
import {
  Modal,
  ModalVisible,
  useExitSnapshot,
  SearchStatus,
  FolderSelect,
  Preview,
  type Panel,
  type Show,
  type CardTarget,
} from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

type Props = {
  s: Store
  show: Show
  shelf: Shelf
  panel: NonNullable<Panel>
  result?: ReturnType<typeof useSearchResult>
}
// Retain the owner only until Radix's deferred close-autofocus has released it.
export function PanelStack({ panel, s, show, shelf }: { panel: Panel; s: Store; show: Show; shelf: Shelf }) {
  const [last, hold] = useState<Panel>(panel)
  useEffect(() => {
    if (panel) hold(panel)
  }, [panel])
  const active = panel || last
  const result = useSearchResult(panel, active, s, shelf)
  // A library update during exit must not replace the root (including its
  // generation/item key or the missing-item branch) before close-autofocus.
  const content = useExitSnapshot(
    active ? (
      <Panels key={active.type} panel={active} s={s} show={show} shelf={shelf} result={result} />
    ) : null,
    !!active && !panel
  )
  if (!active) return null
  return (
    <DialogOwnerContext.Provider value={() => hold((current) => (current === active ? null : current))}>
      <ModalVisible.Provider value={!!panel}>{content}</ModalVisible.Provider>
    </DialogOwnerContext.Provider>
  )
}
function Panels({ s, show, panel: p, shelf, result }: Props) {
  const visible = useContext(ModalVisible)
  const accepted = useRef({ panel: p, visible, mounted: true })
  const running = useRef(false)
  useLayoutEffect(() => {
    accepted.current = { panel: p, visible, mounted: true }
  })
  useLayoutEffect(
    () => () => {
      accepted.current.mounted = false
    },
    []
  )
  const current = () => accepted.current.mounted && accepted.current.visible && accepted.current.panel === p
  const close = () => {
    if (current()) show(null)
  }
  const { lib } = s
  // During read-only browsing a new library can arrive with the very
  // same numeric IDs. Never mount a card from it under the old dialog.
  const release = useContext(DialogOwnerContext)
  const [initialApi] = useState(s.api)
  const replaced = (p.type === 'detail' || p.type === 'importFolder') && initialApi !== s.api
  useLayoutEffect(() => {
    if (!replaced || !visible) return
    // The old dialog cannot animate out against another generation.
    // Release the retained owner here as well as closing the visible panel.
    release?.()
    show(null)
  }, [replaced, visible, release, show])
  const [name, setName] = useState(
    p.type === 'folder' ? (p.folder?.name ?? '') : p.type === 'plan' ? (p.plan?.name ?? '') : ''
  )
  const [folder, setFolder] = useState(p.type === 'folder' ? p.parent : 0)
  const [trail, remember] = useState<CardTarget[]>([])
  const [filter, setFilter] = useState('')
  const [busy, work] = useState(false)
  const op = async (f: () => Promise<unknown>) => {
    if (!current() || running.current) return
    running.current = true
    work(true)
    try {
      await f()
    } catch (e) {
      toast.error(explain(e))
    } finally {
      running.current = false
      work(false)
    }
  }
  if (replaced) return null
  if (p.type === 'add')
    return (
      <Modal title={tr('Добавить')} close={close} width="grid-cols-1">
        <Capture
          s={s}
          close={close}
          collect={(tags) => show({ type: 'collect', tags })}
          importFolder={(files, parent) => {
            if (current() && s.api === initialApi) show({ type: 'importFolder', files, parent })
          }}
        />
      </Modal>
    )
  if (p.type === 'importFolder')
    return <FolderImport s={s} close={close} current={current} files={p.files} parent={p.parent} />
  if (p.type === 'collect') return <CollectPanel s={s} close={close} initialTags={p.tags} />
  if (p.type === 'collection')
    return <CollectionDialog target={p} s={s} shelf={shelf} current={current} close={close} />
  if (p.type === 'tags')
    return <TagDialog key={lib.generation ?? lib.identity} s={s} ids={p.ids} close={close} />
  if (p.type === 'settings') return <Settings s={s} close={close} initial={p.section} />
  if (p.type === 'trashBoard')
    return <TrashBoard key={p.board.id} s={s} shelf={shelf} target={p} close={close} />
  if (p.type === 'placeBoard') return <BoardPlacement s={s} shelf={shelf} target={p} close={close} />
  if (p.type === 'pickItems') return <PickItems s={s} close={close} />
  if (p.type === 'uses') return <UsedIn key={p.id} s={s} shelf={shelf} show={show} id={p.id} close={close} />
  if (p.type === 'detail') {
    const it = lib.items.find((i) => i.id === p.id)
    return it ? (
      <CardScreen>
        <Detail
          key={`${lib.generation ?? lib.identity}-${it.id}`}
          item={cardRow(p, s.api, it)}
          search={result?.version === it.updated ? result.query : undefined}
          imageQuery={shelf.imageHits?.get(it.id)}
          shelf={shelf}
          board={p.board}
          browsed={p.browsed}
          anchor={p.anchor}
          reader={p.reader}
          focusOrigin={p.focusOrigin}
          s={s}
          show={show}
          renderUses={(dismiss) => <UsedIn s={s} shelf={shelf} show={show} id={p.id} close={dismiss} />}
          open={(id) => {
            remember([...trail.slice(-30), p])
            show({ type: 'detail', id })
          }}
          back={
            !trail.length
              ? undefined
              : () => {
                  remember(trail.slice(0, -1))
                  show(trail.at(-1)!)
                }
          }
        />
      </CardScreen>
    ) : (
      <Modal title={tr('Материал недоступен')} close={close}>
        <Button onClick={close}>{tr('Закрыть')}</Button>
      </Modal>
    )
  }
  if (p.type === 'plan' || p.type === 'folder') {
    const isPlan = p.type === 'plan',
      id = isPlan ? p.plan?.id : p.folder?.id
    const title = id
      ? isPlan
        ? tr('Изменить список')
        : tr('Изменить папку')
      : isPlan
        ? tr('Новый список')
        : p.parent
          ? tr('Новая подпапка')
          : tr('Новый проект')
    const submit = () =>
      op(async () => {
        const r = await s.rpc(isPlan ? 'plan' : 'folder', { name: name.trim(), folder, id: id ?? 0 })
        s.go({ type: isPlan ? 'plan' : 'folder', id: id ?? r.id })
        close()
      })
    return (
      <Modal
        title={title}
        close={close}
        width="sm:max-w-sm"
        focusOrigin={p.type === 'folder' ? p.focusOrigin : undefined}
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Input
            autoFocus
            maxLength={isPlan ? 80 : 90}
            placeholder={isPlan ? tr('Например, «Изучить Lumen»') : tr('Например, Unreal Engine')}
            aria-label={tr('Название')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {!isPlan && (
            <FolderSelect
              value={folder}
              change={setFolder}
              root={tr('В корне проектов')}
              folders={lib.folders}
              exclude={id ? descend(lib.folders, id) : undefined}
              wide
            />
          )}
          <Button type="submit" className="justify-self-end" disabled={!name.trim() || busy}>
            {id ? tr('Сохранить') : tr('Создать')}
          </Button>
        </form>
      </Modal>
    )
  }
  if (p.type === 'move' || p.type === 'pickPlan' || p.type === 'moveBoard') {
    const plans = p.type === 'pickPlan'
    const board = p.type === 'moveBoard' ? p.board : undefined
    const passed = (n: string) => alias(n).includes(alias(filter))
    const choices = plans
      ? lib.plans.map((plan) => ({ ...plan, depth: 0 }))
      : board
        ? [
            { id: 0, name: tr('Все материалы'), depth: 0 },
            { id: -1, name: tr('Входящие'), depth: 0 },
            ...tree(lib.folders),
          ]
        : [{ id: 0, name: tr('Входящие'), depth: 0 }, ...tree(lib.folders)]
    const pick = (id: number) =>
      op(async () => {
        if (p.type === 'moveBoard') {
          await moveInTree(s, p, id, shelf.activeBoard, shelf.visit)
          close()
          return
        }
        const result = plans ? await s.addPlan(p.ids, id) : await s.move(p.ids, id)
        if (result) close()
      })
    return (
      <Modal title={plans ? tr('В список изучения') : tr('Переместить')} close={close} width="sm:max-w-sm">
        {board && (
          <p className="flex items-center gap-2 text-sm wrap-anywhere">
            <Presentation className="size-4 shrink-0" />
            {board.name}
          </p>
        )}
        {choices.length > 7 && (
          <Input placeholder={tr('Найти…')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        <div className="max-h-[42vh] overflow-y-auto">
          {choices
            .filter((f) => passed(f.name))
            .map((f) => {
              const has = board
                ? board.scope === f.id
                : p.type === 'pickPlan' &&
                  p.ids.every((id) => lib.steps.some((st) => st.item === id && st.plan === f.id))
              return (
                <button
                  key={f.id}
                  className="nav-row"
                  style={{ paddingLeft: 8 + Math.min(f.depth, 5) * 16 }}
                  disabled={busy || (!!board && has)}
                  onClick={() => pick(f.id)}
                >
                  {plans ? (
                    <ClipboardList />
                  ) : board && f.id === 0 ? (
                    <Library />
                  ) : f.id <= 0 ? (
                    <Inbox />
                  ) : (
                    <Folder />
                  )}
                  {f.name}
                  {has && <Check className="ml-auto" />}
                </button>
              )
            })}
        </div>
        {p.type !== 'moveBoard' && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void op(async () => {
                const res = await s.rpc(plans ? 'plan' : 'folder', {
                  name: name.trim(),
                  folder: !plans && s.place.type === 'folder' ? s.place.id : 0,
                })
                const done = plans ? await s.addPlan(p.ids, res.id) : await s.move(p.ids, res.id)
                if (done) close()
              })
            }}
          >
            <Input
              placeholder={plans ? tr('Новый список') : tr('Новая папка')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button size="icon" aria-label={tr('Создать и добавить')} disabled={!name.trim() || busy}>
              <Plus />
            </Button>
          </form>
        )}
      </Modal>
    )
  }
  const msg =
    p.type === 'remove'
      ? lib.boardHistory
        ? tr('Карточки исчезнут и из истории досок. Отдельные копии и архивы сохранятся.')
        : tr('Безвозвратно удалить выбранные материалы? Восстановить их можно будет только из копии.')
      : p.type === 'deletePlan'
        ? tr('Сами материалы останутся в библиотеке.')
        : tr(
            'Материалы, подпапки и доски перейдут на уровень выше. Материалы из корневого проекта перейдут во «Входящие».'
          )
  return (
    <Modal
      title={
        p.type === 'remove'
          ? tr('Удалить навсегда?')
          : p.type === 'deletePlan'
            ? tr('Удалить список?')
            : tr('Удалить папку?')
      }
      description={
        (p.type === 'deleteFolder' || p.type === 'deletePlan') && typeof lib.hasEntityTrash === 'boolean'
          ? msg + ' ' + tr('Восстановить можно из корзины.')
          : msg
      }
      close={close}
      width="sm:max-w-sm"
    >
      <div className="flex gap-2 justify-end">
        <Button variant="ghost" onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button
          disabled={busy}
          variant="destructive"
          onClick={() =>
            op(async () => {
              if (p.type === 'remove') {
                await s.rpc('purge', { ids: p.ids })
                s.select(new Set())
              } else if (p.type === 'deleteFolder' || p.type === 'deletePlan')
                await s.rpc(p.type, { id: p.id })
              close()
            })
          }
        >
          {tr('Удалить')}
        </Button>
      </div>
    </Modal>
  )
}
function PickItems({ s, close }: { s: Store; close: () => void }) {
  const { lib, place } = s
  const input = useRef<HTMLInputElement>(null)
  const [query, search] = useState(''),
    [choice, choose] = useState<number[]>([])
  const [limit, more] = useState(40),
    [busy, work] = useState(false)
  const bodies = useBodyQuery(s.api, lib, query)
  const matches = useMemo(() => {
    const existing = new Set(lib.steps.filter((st) => st.plan === place.id).map((st) => st.item))
    const available = lib.items.filter((i) => !i.trashed && !existing.has(i.id))
    return filterByTagQuery(available, query, lib, bodies.hits)
  }, [lib, query, place.id, bodies.hits])
  const order = useMemo(() => new Map(choice.map((id, index) => [id, index + 1])), [choice])
  const group =
    !bodies.pending && !bodies.error && matches.length > 1 && parseTagQuery(query, lib.tags).ids.length > 0
  const picked = group && matches.every((i) => order.has(i.id))
  function toggleGroup() {
    if (picked) {
      const visible = new Set(matches.map((i) => i.id))
      choose(choice.filter((id) => !visible.has(id)))
    } else choose([...choice, ...matches.filter((i) => !order.has(i.id)).map((i) => i.id)])
  }
  function changeQuery(value: string) {
    search(value)
    more(40)
  }
  const submit = async (ids: number[]) => {
    if (busy || !ids.length) return
    work(true)
    const saved = await s.addPlan(ids, place.id)
    if (saved) close()
    work(false)
  }
  return (
    <Modal
      title={tr('Добавить в «{name}»', { name: label(lib, place) })}
      close={close}
      width="grid-cols-1 sm:max-w-lg"
    >
      <div className="relative min-w-0">
        <Input
          ref={input}
          aria-label={tr('Поиск материалов')}
          placeholder={lib.tags ? tr('Название, #тег или заметка') : tr('Название, папка или заметка')}
          value={query}
          autoFocus
          onChange={(e) => changeQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
            if (
              e.key === 'Enter' &&
              (choice.length || (!bodies.pending && !bodies.error && matches.length === 1))
            )
              void submit(choice.length ? choice : [matches[0].id])
          }}
        />
        <TagSuggestions tags={lib.tags} input={input} query={query} onSelect={changeQuery} />
      </div>
      {group && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="justify-self-start"
          disabled={busy}
          onClick={toggleGroup}
        >
          {picked ? tr('Снять выделение') : tr('Выбрать все')} · {matches.length}
        </Button>
      )}
      <div className="picker-results" aria-busy={bodies.pending}>
        {bodies.pending || bodies.error ? (
          <SearchStatus {...bodies} />
        ) : (
          !matches.length && (
            <p className="muted text-center p-7">
              {query ? tr('Ничего не найдено') : tr('Здесь появятся материалы, которых ещё нет в списке.')}
            </p>
          )
        )}
        {matches.slice(0, limit).map((i) => {
          const index = order.get(i.id)
          return (
            <button
              key={i.id}
              type="button"
              className="picker-row"
              aria-pressed={!!index}
              disabled={busy}
              onClick={() => choose(index ? choice.filter((id) => id !== i.id) : [...choice, i.id])}
            >
              <Preview it={i} api={s.api} small />
              <span className="min-w-0 flex-1">
                <span className="mat-title">{i.title}</span>
                <span className="mat-source">
                  <span>{source(i)}</span>
                  <TagSummary tags={lib.tags} item={i} />
                </span>
              </span>
              <span
                className="picker-index"
                style={
                  index && index >= 100 ? { width: 'auto', paddingInline: 5, borderRadius: 99 } : undefined
                }
              >
                {index ?? <Plus />}
              </span>
            </button>
          )
        })}
        {matches.length > limit && (
          <Button variant="ghost" className="w-full" onClick={() => more(limit + 40)}>
            {tr('Ещё')}
          </Button>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="muted">{tr('Шаги добавятся в порядке выбора')}</span>
        <Button disabled={!choice.length || busy} onClick={() => submit(choice)}>
          {tr('Добавить')}
          {choice.length ? ' · ' + choice.length : ''}
        </Button>
      </div>
    </Modal>
  )
}
function UsedIn({
  s,
  shelf,
  show,
  id,
  close,
}: Pick<Props, 's' | 'shelf' | 'show'> & { id: number; close: () => void }) {
  const { lib, api } = s
  const [used, setUsed] = useState<Set<number>>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const item = lib.items.find((i) => i.id === id)
  const steps = new Map(lib.steps.filter((st) => st.item === id).map((st) => [st.plan, st]))
  const boards = lib.boards || []
  const revisions = boards.map((b) => b.id + '-' + b.version).join(',')
  useEffect(() => {
    let active = true
    setError('')
    if (boards.length) {
      setUsed(undefined)
      void api.rpc<{ boards: number[] }>('usages', { id }).then(
        (r) => {
          if (active) setUsed(new Set(r.boards))
        },
        (err) => {
          if (active) setError(explain(err))
        }
      )
    } else setUsed(new Set())
    return () => {
      active = false
    }
  }, [api, id, revisions, attempt])
  const folder = item?.folder ?? 0
  const folderPlace = folder ? { type: 'folder' as const, id: folder } : { type: 'inbox' as const, id: 0 }
  const scopeName = (scope: number) =>
    label(lib, { type: scope === -1 ? 'inbox' : scope === 0 ? 'all' : 'folder', id: scope })
  const jump = (fn: () => void) => {
    show(null)
    fn()
  }
  return (
    <Modal
      title={tr('Где используется')}
      description={item?.title}
      close={close}
      width="sm:max-w-md references-panel"
    >
      {!item || item.trashed ? (
        <p className="muted">{tr('Материал недоступен')}</p>
      ) : (
        <div className="reference-places">
          <button onClick={() => jump(() => shelf.visitShelf(folderPlace, id))}>
            <Folder />
            <span>
              {label(lib, folderPlace)}
              <small>{tr('Папка')}</small>
            </span>
            <ChevronRight />
          </button>
          {lib.plans
            .filter((p) => steps.has(p.id))
            .map((p) => (
              <button key={p.id} onClick={() => jump(() => s.go({ type: 'plan', id: p.id }, id))}>
                <ClipboardList />
                <span>
                  {p.name}
                  <small>{steps.get(p.id)?.done ? tr('Изучено') : tr('Список')}</small>
                </span>
                <ChevronRight />
              </button>
            ))}
          {boards
            .filter((b) => used?.has(b.id))
            .map((b) => (
              <button key={b.id} onClick={() => jump(() => shelf.visit(b, id))}>
                <Presentation />
                <span>
                  {b.name}
                  <small>
                    {tr('Доска ·') + ' '}
                    {scopeName(b.scope)}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          {error ? (
            <div role="alert" className="grid gap-1">
              <span className="muted">{error}</span>
              <Button variant="outline" onClick={() => retry((n) => n + 1)}>
                {tr('Повторить')}
              </Button>
            </div>
          ) : !used ? (
            <p role="status" className="muted">
              {tr('Ищем доски…')}
            </p>
          ) : !used.size && !steps.size ? (
            <p className="muted">{tr('Материала пока нет на досках и в списках.')}</p>
          ) : null}
        </div>
      )}
    </Modal>
  )
}
