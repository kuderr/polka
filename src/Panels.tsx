import { tr } from './i18n.ts'
import { useEffect, useRef, useState, useMemo, Fragment } from 'react'
import { cn } from './lib/utils'
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Folder,
  FolderInput,
  ImagePlus,
  Network,
  PenLine,
  Presentation,
  ChevronRight,
  Plus,
  RefreshCw,
  Trash2,
  Undo2,
  ZoomIn,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Settings } from './Settings'
import { Reader, readerType } from './Reader'
import { ImageViewer, saveImage } from './ImageViewer'
import { ContextActions } from './ContextActions'
import { copyOrSelect } from './ManualCopy'
import { Capture, CollectPanel } from './Capture'
import { copy, explain, openLink } from './api'
import { tree, descend, source, webURL, label, alias, filterItems, containsSecret, type Item } from './model'
import { shortDate, fullDate } from './shelf'
import { reduced } from './Motion'
import {
  Modal,
  ModalVisible,
  FolderSelect,
  SourceButton,
  Preview,
  IconButton,
  Menu,
  type Action,
  type Actions,
  type Panel,
  type Show,
} from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import { matchesShortcut } from './shortcuts.ts'
import { copyMarkdown } from './share'

type Props = { s: Store; show: Show; shelf: Shelf; panel: NonNullable<Panel> }
// Radix keeps the portal alive until its exit animation ends.
export function PanelStack({ panel, s, show, shelf }: { panel: Panel; s: Store; show: Show; shelf: Shelf }) {
  const [last, hold] = useState<Panel>(panel)
  useEffect(() => {
    if (panel) {
      hold(panel)
      return
    }
    const timer = setTimeout(() => hold(null), reduced() ? 0 : 160)
    return () => clearTimeout(timer)
  }, [panel])
  const active = panel || last
  if (!active) return null
  return (
    <ModalVisible.Provider value={!!panel}>
      <Panels key={active.type} panel={active} s={s} show={show} shelf={shelf} />
    </ModalVisible.Provider>
  )
}
function Panels({ s, show, panel: p, shelf }: Props) {
  const close = () => show(null)
  const { lib } = s
  const [name, setName] = useState(
    p.type === 'folder' ? (p.folder?.name ?? '') : p.type === 'plan' ? (p.plan?.name ?? '') : ''
  )
  const [folder, setFolder] = useState(p.type === 'folder' ? p.parent : 0)
  const [filter, setFilter] = useState('')
  const [busy, work] = useState(false)
  const op = async (f: () => Promise<unknown>) => {
    if (busy) return
    work(true)
    try {
      await f()
    } catch (e) {
      toast.error(explain(e))
    } finally {
      work(false)
    }
  }
  if (p.type === 'add')
    return (
      <Modal title={tr('Добавить')} close={close}>
        <Capture s={s} close={close} collect={() => show({ type: 'collect' })} />
      </Modal>
    )
  if (p.type === 'collect') return <CollectPanel s={s} close={close} />
  if (p.type === 'settings') return <Settings s={s} close={close} />
  if (p.type === 'pickItems') return <PickItems s={s} close={close} />
  if (p.type === 'uses') return <UsedIn key={p.id} s={s} shelf={shelf} show={show} id={p.id} back={p.back} />
  if (p.type === 'detail') {
    const it = lib.items.find((i) => i.id === p.id)
    return it ? (
      <Detail key={it.id} item={it} s={s} show={show} />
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
      <Modal title={title} close={close} width="sm:max-w-sm">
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
  if (p.type === 'move' || p.type === 'pickPlan') {
    const plans = p.type === 'pickPlan'
    const passed = (n: string) => alias(n).includes(alias(filter))
    const choices = plans
      ? lib.plans.map((plan) => ({ ...plan, depth: 0 }))
      : [{ id: 0, name: tr('Входящие'), depth: 0 }, ...tree(lib.folders)]
    const pick = (id: number) =>
      op(async () => {
        const result = plans ? await s.addPlan(p.ids, id) : await s.move(p.ids, id)
        if (result) close()
      })
    return (
      <Modal title={plans ? tr('В список изучения') : tr('Переместить')} close={close} width="sm:max-w-sm">
        {choices.length > 7 && (
          <Input placeholder={tr('Найти…')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        <div className="max-h-[42vh] overflow-y-auto">
          {choices
            .filter((f) => passed(f.name))
            .map((f) => {
              const has =
                plans && p.ids.every((id) => lib.steps.some((st) => st.item === id && st.plan === f.id))
              return (
                <button
                  key={f.id}
                  className="nav-row"
                  style={{ paddingLeft: 8 + Math.min(f.depth, 5) * 16 }}
                  disabled={busy}
                  onClick={() => pick(f.id)}
                >
                  {plans ? <ClipboardList /> : <Folder />}
                  {f.name}
                  {has && <Check className="ml-auto" />}
                </button>
              )
            })}
        </div>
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
      </Modal>
    )
  }
  const msg =
    p.type === 'remove'
      ? tr('Безвозвратно удалить выбранные материалы? Восстановить их можно будет только из копии.')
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
      description={msg}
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
  const [query, search] = useState(''),
    [choice, choose] = useState<number[]>([])
  const [limit, more] = useState(40),
    [busy, work] = useState(false)
  const matches = useMemo(() => {
    const existing = new Set(lib.steps.filter((st) => st.plan === place.id).map((st) => st.item))
    const available = lib.items.filter((i) => !i.trashed && !existing.has(i.id))
    return query.trim() ? filterItems(available, query, lib.folders) : available
  }, [lib, query, place.id])
  const submit = async (ids: number[]) => {
    if (busy || !ids.length) return
    work(true)
    const saved = await s.addPlan(ids, place.id)
    if (saved) close()
    work(false)
  }
  return (
    <Modal title={tr('Добавить в «{name}»', { name: label(lib, place) })} close={close} width="sm:max-w-lg">
      <Input
        aria-label={tr('Поиск материалов')}
        placeholder={tr('Название, папка или заметка')}
        value={query}
        autoFocus
        onChange={(e) => {
          search(e.target.value)
          more(40)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' && (choice.length || matches.length === 1))
            void submit(choice.length ? choice : [matches[0].id])
        }}
      />
      <div className="picker-results">
        {!matches.length && (
          <p className="muted text-center p-7">
            {query ? tr('Ничего не найдено') : tr('Здесь появятся материалы, которых ещё нет в списке.')}
          </p>
        )}
        {matches.slice(0, limit).map((i) => {
          const index = choice.indexOf(i.id)
          return (
            <button
              key={i.id}
              type="button"
              className="picker-row"
              aria-pressed={index !== -1}
              disabled={busy}
              onClick={() => choose(index !== -1 ? choice.filter((id) => id !== i.id) : [...choice, i.id])}
            >
              <Preview it={i} api={s.api} small />
              <span className="min-w-0 flex-1">
                <span className="mat-title">{i.title}</span>
                <span className="mat-source">{source(i)}</span>
              </span>
              <span className="picker-index">{index !== -1 ? index + 1 : <Plus />}</span>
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
function openAddress(url: string) {
  void openLink(url).catch((e) => toast.error(explain(e)))
}

function copyLink(url: string): Action {
  return {
    name: tr('Скопировать ссылку'),
    icon: <Copy />,
    on: async () => {
      try {
        // Keep private links out of the manual clipboard fallback.
        if (containsSecret(url)) await copy(url)
        else if (!(await copyOrSelect(url))) return
        toast.success(tr('Ссылка скопирована'))
      } catch (e) {
        toast.error(explain(e))
      }
    },
  }
}

export function LinkedText({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]\n]{1,500}\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"]+)/gi)
  return (
    <>
      {parts.map((part, i) => {
        const block = part.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/i)
        const url = block ? block[2] : part.replace(/[.,!;:]+$/, '')
        if (!webURL(url)) return part
        const open = () => openAddress(url)
        return (
          <Fragment key={i}>
            <ContextActions
              items={() => [{ name: tr('Открыть'), icon: <ExternalLink />, on: open }, copyLink(url)]}
            >
              <button className="inline-link" title={url} onClick={open}>
                {block?.[1] || url}
              </button>
            </ContextActions>
            {!block && part.slice(url.length)}
          </Fragment>
        )
      })}
    </>
  )
}
function Detail({ item: i, s, show }: { item: Item; s: Store; show: Show }) {
  const [title, setTitle] = useState(i.title),
    [body, setBody] = useState(i.body),
    [url, setUrl] = useState(i.url)
  const [version, setVersion] = useState(i.updated)
  const [editing, edit] = useState(false),
    [saving, busy] = useState(false),
    [large, zoom] = useState(false)
  const id = i.id,
    up = useRef<HTMLInputElement>(null)
  const dirty = title !== i.title || body !== i.body || url !== i.url
  const valid = !!title.trim() && (!i.url || webURL(url.trim()))
  const [cancel, ask] = useState(false)
  const [reading, read] = useState(false)
  const type = readerType(i)
  useEffect(() => {
    if (!editing) {
      setTitle(i.title)
      setBody(i.body)
      setUrl(i.url)
      setVersion(i.updated)
    }
  }, [i.title, i.body, i.url, i.updated, editing])
  async function apply() {
    if (!valid || saving) return
    if (!dirty) {
      edit(false)
      return
    }
    busy(true)
    await s.run(
      () => s.rpc('edit', { id, title, body, version, url: url.trim() }),
      () => {
        edit(false)
        toast.success(tr('Изменения сохранены'))
      }
    )
    busy(false)
  }
  const close = () => (large ? zoom(false) : editing && dirty ? ask(true) : show(null))
  const download = () =>
    void s.run(async () => {
      if (await s.api.download(i.attachment, i.filename)) toast.success(tr('Файл сохранён'))
    })
  const inPlan = s.lib.steps.some((st) => st.item === id && st.plan === 1)
  const flag = s.lib.folders.find((f) => f.id === i.folder)
  if (reading && type) return <Reader item={i} api={s.api} close={() => read(false)} download={download} />
  if (large) return <ImageViewer key={i.cover} api={s.api} item={i} close={close} />
  const editAction = {
    name: i.body ? tr('Изменить') : tr('Добавить заметку'),
    icon: <PenLine />,
    on: () => edit(true),
  }
  const restore = {
    name: tr('Восстановить'),
    icon: <Undo2 />,
    on: () => void s.trash([id], false).then((r) => r && show(null)),
  }
  const enlarge = { name: tr('Увеличить изображение'), icon: <ZoomIn />, on: () => zoom(true) }
  const coverActions: Actions = [
    { name: tr('Загрузить обложку'), icon: <ImagePlus />, on: () => up.current?.click() },
    !!i.url && {
      name: tr('Обновить превью'),
      icon: <RefreshCw />,
      on: () =>
        void s.run(
          () => s.rpc('retry', { id }),
          () => toast.success(tr('Загружаю данные'))
        ),
    },
  ]
  const menu: Actions = [
    { name: tr('Где используется'), icon: <Network />, on: () => show({ type: 'uses', id, back: true }) },
    { name: tr('Скопировать как Markdown'), icon: <Copy />, on: () => void copyMarkdown([i]) },
    !!i.url && copyLink(i.url),
    'line',
    {
      name: tr('В другой список'),
      icon: <ClipboardList />,
      on: () => show({ type: 'pickPlan', ids: [id] }),
    },
    { name: tr('Переместить'), icon: <FolderInput />, on: () => show({ type: 'move', ids: [id] }) },
    'line',
    ...coverActions,
    'line',
    {
      name: tr('В корзину'),
      warn: true,
      icon: <Trash2 />,
      on: () => void s.trash([id]).then((r) => r && show(null)),
    },
  ]
  const cardActions: Actions = i.trashed
    ? [restore]
    : [
        !!i.url && { name: tr('Открыть источник'), icon: <ExternalLink />, on: () => openAddress(i.url) },
        !!i.attachment && { name: tr('Сохранить файл'), icon: <Download />, on: download },
        editAction,
        'line',
        ...menu,
      ]
  const imageActions: Actions = [
    enlarge,
    {
      name: tr('Сохранить изображение'),
      icon: <Download />,
      on: () =>
        void s.run(async () => {
          if (await saveImage(s.api, i)) toast.success(tr('Файл сохранён'))
        }),
    },
  ]
  if (!i.trashed) imageActions.push('line', ...coverActions)
  return (
    <Modal title={editing ? tr('Изменить материал') : i.title} close={close} width="sm:max-w-[600px]">
      {editing ? (
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-sm">
            {tr('Название')}
            <Input maxLength={500} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {i.url && (
            <label className="grid gap-1.5 text-sm">
              {tr('Ссылка')}
              <Input
                type="url"
                maxLength={16383}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-invalid={!webURL(url.trim())}
              />
            </label>
          )}
          <label className="grid gap-1.5 text-sm">
            {tr('Заметка')}
            <Textarea
              className="min-h-36 max-h-[45vh]"
              value={body}
              placeholder={tr('Что запомнить, куда вернуться…')}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (matchesShortcut(e.nativeEvent, 'save')) {
                  e.preventDefault()
                  void apply()
                }
              }}
            />
          </label>
          {cancel && (
            <div className="flex items-center gap-2 text-sm">
              <span>{tr('Отменить правки?')}</span>
              <Button variant="destructive" size="sm" onClick={() => show(null)}>
                {tr('Да, закрыть')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => ask(false)}>
                {tr('Нет')}
              </Button>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                edit(false)
                ask(false)
              }}
            >
              {tr('Отмена')}
            </Button>
            <Button disabled={!valid || saving} onClick={apply}>
              {tr('Сохранить')}
            </Button>
          </div>
        </div>
      ) : (
        <ContextActions items={cardActions}>
          <div className="grid gap-4 min-w-0">
            {!!i.cover && (
              <ContextActions items={imageActions}>
                <button className="zoomable" aria-label={enlarge.name} onClick={enlarge.on}>
                  <Preview api={s.api} it={i} large />
                </button>
              </ContextActions>
            )}
            <div className="flex gap-x-3 gap-y-1 flex-wrap items-center min-w-0 muted">
              <span className="truncate" title={i.url}>
                {source(i)}
              </span>
              <button
                className="flex items-center gap-1 hover:underline"
                onClick={() => {
                  s.go(flag ? { type: 'folder', id: i.folder } : { type: 'inbox', id: 0 })
                  show(null)
                }}
              >
                <Folder className="size-3.5" />
                {flag?.name ?? tr('Входящие')}
              </button>
              <time
                className="ml-auto"
                title={tr('Добавлено {date} · Изменено {updated}', {
                  date: fullDate(i.created),
                  updated: fullDate(i.updated),
                })}
              >
                {shortDate(i.created)}
              </time>
            </div>
            {i.description && (
              <p className="text-sm text-muted-foreground line-clamp-5 wrap-anywhere select-text">
                {i.description}
              </p>
            )}
            {i.body && (
              <div className="detail-text">
                <LinkedText text={i.body} />
              </div>
            )}
            {!i.trashed ? (
              <div className="flex justify-between gap-2 flex-wrap items-center pt-2">
                <div className="flex gap-2 flex-wrap">
                  <SourceButton item={i} />
                  {type && (
                    <Button onClick={() => read(true)}>
                      {type === 'pdf'
                        ? tr('Открыть PDF')
                        : type === 'text'
                          ? tr('Читать')
                          : tr('Воспроизвести')}
                    </Button>
                  )}
                  {!!i.attachment && (
                    <Button variant={type ? 'outline' : 'default'} onClick={download}>
                      <Download />
                      {tr('Сохранить файл')}
                    </Button>
                  )}
                  <Button variant="outline" onClick={editAction.on}>
                    {editAction.name}
                  </Button>
                </div>
                <div className="flex items-center ml-auto">
                  <IconButton
                    label={inPlan ? tr('Убрать из «На сегодня»') : tr('На сегодня')}
                    className={cn(inPlan && 'text-foreground bg-muted')}
                    onClick={() =>
                      inPlan
                        ? void s.run(() => s.rpc('removeSteps', { plan: 1, ids: [id] }))
                        : void s.addPlan([id])
                    }
                  >
                    {inPlan ? <Check /> : <ClipboardList />}
                  </IconButton>
                  <Menu items={menu} />
                  <input
                    type="file"
                    hidden
                    ref={up}
                    aria-label={tr('Обложка')}
                    accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (!f) return
                      void s.run(async () => {
                        await s.api.upload(f, { folder: 0, plan: 0 }, id)
                        await s.refresh(s.api)
                        toast.success(tr('Обложка изменена'))
                      })
                    }}
                  />
                </div>
              </div>
            ) : (
              <Button onClick={restore.on}>
                {restore.icon}
                {restore.name}
              </Button>
            )}
          </div>
        </ContextActions>
      )}
    </Modal>
  )
}

function UsedIn({
  s,
  shelf,
  show,
  id,
  back,
}: Pick<Props, 's' | 'shelf' | 'show'> & { id: number; back?: boolean }) {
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
      close={() => show(back ? { type: 'detail', id } : null)}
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
