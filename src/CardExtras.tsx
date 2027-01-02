import { useState, useMemo, useEffect, useRef, type ReactNode } from 'react'
import {
  Check,
  CheckSquare,
  Link2,
  ExternalLink,
  ImagePlus,
  ImageIcon,
  Plus,
  RefreshCw,
  X,
  Trash2,
  ArrowUpRight,
  LoaderCircle,
  MoreHorizontal,
} from 'lucide-react'
import { toast } from 'sonner'
import { tr } from './i18n'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { IconButton, RemoteImage, Menu, type Actions } from './ui'
import { ContextActions } from './ContextActions'
import type { Api, LinkPreview } from './api'
import { domain, source, type Item } from './model'
import { copyLink, openAddress, LinkedText } from './NoteLink'
import { removeNoteLine, toggleTask, type NoteLink, type NoteTask } from './cardNotes'
import { pendingPreview, refreshRelated, relatedItems, type SideDraft, type EntryKind } from './relatedNotes'
import type { Store } from './useLibrary'

function Reference({
  link,
  highlight,
  api,
  item,
  open,
  known,
  allow,
  remove,
}: {
  link: NoteLink
  highlight?: ReactNode
  api: Api
  item?: Item
  open?: (id: number) => void
  known?: Promise<LinkPreview>
  allow: boolean
  remove?: () => void
}) {
  const { url, image } = link
  const [meta, set] = useState<LinkPreview>()
  const [fetching, wait] = useState(false)
  const [refresh, reload] = useState(0)
  const cover = item?.cover
  useEffect(() => {
    if (cover) return
    const abort = new AbortController()
    const manual = !!refresh
    const fresh = manual ? refreshRelated(api, url) : known || pendingPreview(api, url)
    wait(!!fresh)
    void (fresh ?? api.linkPreview(url, false, abort.signal))
      .then((result) => {
        if (abort.signal.aborted) return
        set(result)
        if (manual && !result.image && !result.title && !result.description)
          toast(tr('Не удалось получить превью'))
      })
      .catch(() => {})
      .finally(() => {
        if (!abort.signal.aborted) wait(false)
      })
    return () => abort.abort()
  }, [api, url, cover, known, refresh])
  const name = link.title || item?.title || meta?.title || decodeName(url)
  const visit = () => openAddress(url)
  const internal = item && open ? () => open(item.id) : undefined
  const actions: Actions = [
    !!internal && { name: tr('Открыть карточку'), icon: <ArrowUpRight />, on: internal! },
    { name: tr('Открыть источник'), icon: <ExternalLink />, on: visit },
    copyLink(url),
    allow &&
      !cover && {
        name: tr('Обновить превью'),
        icon: <RefreshCw />,
        on: () => reload((v) => v + 1),
        disabled: fetching,
      },
    !!remove && 'line',
    !!remove && {
      name: image ? tr('Убрать изображение') : tr('Убрать ссылку'),
      icon: <X />,
      on: remove!,
      warn: true,
    },
  ]
  return (
    <ContextActions items={actions}>
      <div className={'note-resource' + (image ? ' note-picture' : '')}>
        <button
          className="resource-main"
          type="button"
          onClick={internal ?? visit}
          title={(meta?.description ? meta.description + '\n' : '') + url}
        >
          <span className="resource-media">
            {cover ? (
              <RemoteImage key={cover} hash={cover} api={api} />
            ) : meta?.image ? (
              <img src={meta.image} alt="" draggable={false} />
            ) : fetching ? (
              <LoaderCircle className="animate-spin" />
            ) : image ? (
              <ImageIcon />
            ) : (
              <Link2 />
            )}
          </span>
          <span className="resource-info">
            <strong>{highlight ?? name}</strong>
            <small>
              {item?.kind === 'link' ? source(item) : domain(url)}
              {!internal && <ArrowUpRight />}
            </small>
          </span>
        </button>
        <Menu items={actions}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="row-action"
            aria-label={tr('Ещё') + ' · ' + name}
          >
            <MoreHorizontal />
          </Button>
        </Menu>
      </div>
    </ContextActions>
  )
}
function decodeName(url: string) {
  const path = new URL(url).pathname.split('/').filter(Boolean).pop()
  if (!path) return domain(url)
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
type Props = {
  s: Store
  item: Item
  body: string
  tasks: NoteTask[]
  links: NoteLink[]
  highlights?: Map<number, ReactNode>
  currentLine?: number
  fresh: Map<string, Promise<LinkPreview>>
  disabled: boolean
  draft?: SideDraft
  issue?: string
  setDraft: (v?: SideDraft) => void
  commit: () => void
  open?: (id: number) => void
  mutate: (value: string, removed?: 'task' | 'link') => void
}
// Include a deep match without loading every preceding link preview.
function pageWithMatch<T extends NoteLink | NoteTask>(entries: T[], limit: number, line?: number) {
  const page = entries.slice(0, limit)
  if (line !== undefined && page.length < entries.length && line > page.at(-1)!.line) {
    const current = entries.find((entry) => entry.line === line)
    if (current) page.push(current)
  }
  return page
}

export function CardExtras({
  s,
  item,
  body,
  tasks,
  links,
  highlights,
  currentLine,
  fresh,
  disabled,
  draft,
  issue,
  setDraft,
  commit,
  open,
  mutate,
}: Props) {
  const [limit, more] = useState(20)
  const [taskLimit, moreTasks] = useState(25)
  const field = useRef<HTMLInputElement>(null)
  const first = draft?.kind
  const readOnly = !!item.trashed
  const visible = pageWithMatch(links, limit, currentLine)
  const visibleTasks = pageWithMatch(tasks, taskLimit, currentLine)
  const relevant = JSON.stringify(visible.map((link) => link.url))
  const matches = useMemo(
    () => relatedItems(s.lib.items, JSON.parse(relevant), item.id),
    [s.lib.items, item.id, relevant]
  )
  const done = tasks.reduce((n, t) => n + Number(t.done), 0)
  const dirty = !!draft?.value.trim()
  const locked = disabled || readOnly
  const label = (kind: EntryKind) =>
    kind === 'task'
      ? tr('Добавить задачу')
      : kind === 'link'
        ? tr('Добавить ссылку')
        : tr('Добавить изображение')
  function entry(kind: EntryKind) {
    if (locked) return
    if (first === kind) {
      if (dirty) field.current?.focus()
      else setDraft()
    } else if (!dirty) setDraft({ kind, value: '' })
  }
  function add(kind: EntryKind) {
    return (
      <IconButton
        className="extra-add"
        label={label(kind)}
        disabled={disabled || (dirty && first !== kind)}
        onClick={() => entry(kind)}
      >
        {first === kind && !dirty ? <X /> : kind === 'image' ? <ImagePlus /> : <Plus />}
      </IconButton>
    )
  }
  function form(input: 'task' | 'link') {
    if (!draft || (draft.kind === 'task') !== (input === 'task')) return null
    const hint =
      input === 'task'
        ? tr('Новая задача')
        : draft.kind === 'image'
          ? tr('Ссылка на изображение')
          : tr('Сюда можно вставить несколько ссылок')
    return (
      <form
        className="extra-form"
        key={draft.kind}
        onSubmit={(e) => {
          e.preventDefault()
          if (dirty && !disabled) commit()
        }}
      >
        <Input
          ref={field}
          autoFocus
          placeholder={input === 'task' ? hint : 'https://'}
          aria-label={hint}
          title={hint}
          aria-invalid={!!issue}
          value={draft.value}
          autoComplete="off"
          disabled={disabled}
          onPaste={(e) => {
            if (input === 'task') return
            const text = e.clipboardData.getData('text/plain')
            if (!/[\r\n]/.test(text)) return
            e.preventDefault()
            const inputEl = e.currentTarget
            inputEl.setRangeText(
              text.trim().replace(/\s+/g, ' '),
              inputEl.selectionStart ?? 0,
              inputEl.selectionEnd ?? 0,
              'end'
            )
            setDraft({ ...draft, value: inputEl.value })
          }}
          onChange={(e) => setDraft({ ...draft, value: e.target.value })}
        />
        <Button size="icon-sm" aria-label={tr('Готово')} disabled={!dirty || disabled} type="submit">
          <Check />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr('Отменить')}
          type="button"
          disabled={disabled}
          onClick={() => setDraft()}
        >
          <X />
        </Button>
        {issue && <small role="alert">{issue}</small>}
      </form>
    )
  }
  const section = (link: NoteLink) => (link.image ? tr('Изображения') : link.group)
  const list = [...visible.filter((l) => l.image), ...visible.filter((l) => !l.image)]
  return (
    <aside className="note-extras">
      {(!readOnly || !!tasks.length) && (
        <section>
          <div className="extra-header">
            <h3>
              <CheckSquare />
              {tr('Задачи')}
            </h3>
            {!!tasks.length && (
              <span
                className="extra-total"
                title={tr('Готово {done} из {total}', { done, total: tasks.length })}
              >
                {done}/{tasks.length}
              </span>
            )}
            {!readOnly && <div className="extra-actions">{add('task')}</div>}
          </div>
          {form('task')}
          {visibleTasks.map((task) => (
            <div className="task-line" key={task.line} data-done={task.done}>
              <Checkbox
                checked={task.done}
                aria-label={task.text}
                disabled={locked}
                onCheckedChange={() => mutate(toggleTask(body, task.line))}
              />
              <div className="task-text">{highlights?.get(task.line) ?? <LinkedText text={task.text} />}</div>
              {!readOnly && (
                <IconButton
                  className="row-action"
                  label={tr('Удалить задачу') + ' · ' + task.text}
                  disabled={disabled}
                  onClick={() => mutate(removeNoteLine(body, task.line), 'task')}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
          ))}
          {tasks.length > visibleTasks.length && (
            <Button variant="ghost" size="sm" onClick={() => moreTasks(taskLimit + 25)}>
              {tr('Ещё {count}', { count: tasks.length - visibleTasks.length })}
            </Button>
          )}
        </section>
      )}
      {(!readOnly || !!links.length) && (
        <section>
          <div className="extra-header">
            <h3>
              <Link2 />
              {tr('Ссылки')}
            </h3>
            {!!links.length && <span className="extra-total">{links.length}</span>}
            {!readOnly && (
              <div className="extra-actions">
                {add('image')}
                {add('link')}
              </div>
            )}
          </div>
          {form('link')}
          {list.map((link, index) => (
            <div key={link.line + ' ' + link.url}>
              {!!section(link) && (!index || section(list[index - 1]) !== section(link)) && (
                <h4>{section(link)}</h4>
              )}
              <Reference
                link={link}
                highlight={highlights?.get(link.line)}
                item={matches.get(link.url)}
                api={s.api}
                open={open}
                known={fresh.get(link.url)}
                allow={s.lib.previews && !readOnly}
                remove={locked ? undefined : () => mutate(removeNoteLine(body, link.line), 'link')}
              />
            </div>
          ))}
          {links.length > visible.length && (
            <Button variant="ghost" size="sm" onClick={() => more(limit + 20)}>
              {tr('Ещё {count}', { count: links.length - visible.length })}
            </Button>
          )}
        </section>
      )}
    </aside>
  )
}
