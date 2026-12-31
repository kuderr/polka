import { useEffect, useMemo, useRef, useState } from 'react'
import { Merge, Palette, PenLine, Plus, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tr } from './i18n'
import { keepActiveFocus } from './MenuItems'
import { activeTags, cleanTag, tagIndex, tagKey, validTag } from './tags'
import { Menu, Modal } from './ui'
import { TagDot, TagSelect } from './TagControls'
import type { Tag } from './model'
import type { Store } from './useLibrary'

type Action =
  | { mode: 'create' }
  | { mode: 'edit'; tag: Tag; focus?: 'color' }
  | { mode: 'delete' | 'merge' | 'restore'; tag: Tag }
type Impact = Pick<Tag, 'count' | 'boards' | 'pins'>
type MergePreview = Impact & {
  duplicates: number
  colorConflict: boolean
  pinConflicts: number
  duplicatePins: number
  localAssignments: number
  target: Tag
}

function usage(info: Impact) {
  return (
    <span className="tag-usage">
      {tr('Материалы · {items}   Доски · {boards}   Закрепления · {pins}', {
        items: info.count,
        boards: info.boards,
        pins: info.pins,
      })}
    </span>
  )
}

function TagEditor({
  s,
  action,
  close,
  restoreFocus,
}: {
  s: Store
  action: Action
  close: () => void
  restoreFocus: (event: Event) => void
}) {
  const { mode } = action
  const focusColor = mode === 'edit' && action.focus === 'color'
  const colorInput = useRef<HTMLInputElement>(null)
  const tag = 'tag' in action ? action.tag : undefined
  const [name, rename] = useState(tag?.name ?? '')
  const [color, tint] = useState(tag?.color ?? '')
  const [preview, show] = useState<MergePreview>()
  const [busy, work] = useState(false)
  const pending = useRef(false)
  const { tags } = s.lib
  const { byId, byKey, live } = tagIndex(tags)
  const current = tag && tags?.find((t) => t.id === tag.id)
  const conflict =
    tag &&
    (!current ||
      current.version !== tag.version ||
      current.count !== tag.count ||
      current.boards !== tag.boards ||
      current.pins !== tag.pins)
  const changed = conflict || (preview && byId.get(preview.target.id)?.version !== preview.target.version)
  const title = {
    create: tr('Новый тег'),
    edit: tr('Изменить тег'),
    delete: tr('Удалить тег «{name}»?', { name }),
    merge: tr('Объединить теги'),
    restore: tr('Восстановить тег «{name}»?', { name }),
  }[mode]
  const saveLabel = {
    create: tr('Создать'),
    edit: tr('Сохранить'),
    delete: tr('Удалить'),
    merge: tr('Объединить'),
    restore: tr('Восстановить'),
  }[mode]
  const editing = mode === 'edit' || mode === 'create'
  const value = cleanTag(name)
  const existing = byKey.get(tagKey(value))
  const duplicate = existing && existing.id !== tag?.id
  const ready = editing
    ? validTag(value) && !duplicate && (value !== tag?.name || color !== tag?.color)
    : mode !== 'merge' || !!preview
  const source = tag && { id: tag.id, version: tag.version }
  function cancel() {
    if (!pending.current) close()
  }
  async function check(id: number) {
    if (pending.current) return
    const target = byId.get(id)
    if (!target || !source) return
    pending.current = true
    show(undefined)
    work(true)
    try {
      await s.run(
        () =>
          s.api.rpc<Omit<MergePreview, 'target'>>('mergeTags', {
            ...source,
            to: target.id,
            to_version: target.version,
            dry_run: true,
          }),
        (impact) => show({ ...impact, target })
      )
    } finally {
      pending.current = false
      work(false)
    }
  }
  async function submit() {
    if (!ready || pending.current || changed) return
    pending.current = true
    work(true)
    const op = {
      create: 'createTag',
      edit: 'updateTag',
      delete: 'deleteTag',
      merge: 'mergeTags',
      restore: 'restoreTag',
    }[mode]
    try {
      await s.run(
        () =>
          s.rpc(op, {
            ...source,
            ...(editing ? { name: value, color } : {}),
            ...(preview ? { to: preview.target.id, to_version: preview.target.version } : {}),
          }),
        () => {
          toast.success(tr('Изменения сохранены'))
          close()
        }
      )
    } finally {
      pending.current = false
      work(false)
    }
  }
  return (
    <Modal
      title={title}
      close={cancel}
      width="tag-dialog sm:max-w-sm"
      onOpenAutoFocus={(event) => {
        if (!focusColor) return
        // React autoFocus runs before the parent dialog's FocusScope is paused.
        event.preventDefault()
        colorInput.current?.focus({ preventScroll: true })
      }}
      onCloseAutoFocus={restoreFocus}
    >
      <form
        className="grid gap-4 min-w-0"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {tag && (
          <div>
            {mode === 'merge' && (
              <div className="tag-row">
                <TagDot color={tag.color} />
                <bdi>{tag.name}</bdi>
              </div>
            )}
            {!preview && <p className="muted">{usage(tag)}</p>}
          </div>
        )}
        {editing && (
          <>
            <label className="grid gap-1.5 text-sm">
              {tr('Название')}
              <Input
                autoFocus={!focusColor}
                value={name}
                onChange={(e) => rename(e.target.value)}
                aria-invalid={!!duplicate || (!!value && !validTag(value))}
                disabled={busy}
              />
              {duplicate && (
                <span role="alert" className="text-xs text-destructive">
                  {tr('Такой тег уже есть')}
                </span>
              )}
              {!!value && !validTag(value) && (
                <span role="alert" className="text-xs text-destructive">
                  {tr('В названии тега может быть до 100 символов')}
                </span>
              )}
            </label>
            <div className="flex items-center flex-wrap gap-2">
              <label className="tag-color-field">
                <input
                  ref={colorInput}
                  type="color"
                  value={color || '#64748b'}
                  disabled={busy}
                  aria-label={tr('Цвет тега')}
                  onChange={(e) => tint(e.target.value)}
                />
                <span>
                  {tr('Цвет тега')}
                  {color && <span className="tag-color-value">{color}</span>}
                </span>
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || !color}
                onClick={() => tint('')}
              >
                {tr('Без цвета')}
              </Button>
            </div>
          </>
        )}
        {mode === 'delete' && (
          <p className="text-sm">
            {tr('Материалы останутся в библиотеке. Тег можно восстановить вместе со связями.')}
          </p>
        )}
        {mode === 'restore' && duplicate && (
          <p className="text-sm">{tr('Это имя занято. К нему добавится номер.')}</p>
        )}
        {mode === 'merge' && (
          <>
            <div className="grid gap-2 min-w-0">
              <span className="text-sm">{tr('Сохранить тег')}</span>
              <TagSelect
                tags={live.filter((t) => t.id !== tag?.id)}
                value={preview?.target ?? { id: 0, name: '' }}
                onChange={(t) => void check(t.id)}
                label={tr('Выбрать тег')}
                disabled={busy}
              />
            </div>
            {preview && (
              <div role="status" className="tag-impact">
                <p>
                  {tr('«{from}» станет частью «{to}». Отменить объединение нельзя.', {
                    from: name,
                    to: preview.target.name,
                  })}
                </p>
                <p>{usage(preview)}</p>
                <p>{tr('Повторяющихся связей · {count}', { count: preview.duplicates })}</p>
                {!!preview.duplicatePins && (
                  <p>{tr('Повторяющихся закреплений · {count}', { count: preview.duplicatePins })}</p>
                )}
                {!!preview.localAssignments && (
                  <p>{tr('Блоки и связи на досках · {count}', { count: preview.localAssignments })}</p>
                )}
                {preview.colorConflict && (
                  <p>
                    {tr('Цвета различаются. Сохранится цвет тега «{name}».', { name: preview.target.name })}
                  </p>
                )}
                {!!preview.pinConflicts && (
                  <p>{tr('Закреплений с разными цветами · {count}', { count: preview.pinConflicts })}</p>
                )}
              </div>
            )}
          </>
        )}
        {changed && (
          <p role="alert" className="text-sm">
            {tr('Данные изменились. Открой окно заново.')}
          </p>
        )}
        <div className="flex flex-wrap gap-2 justify-end">
          <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
            {tr('Отмена')}
          </Button>
          <Button
            type="submit"
            variant={mode === 'delete' ? 'destructive' : 'default'}
            disabled={busy || changed || !ready}
          >
            {saveLabel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function TagSettings({ s }: { s: Store }) {
  const root = useRef<HTMLElement>(null)
  const create = useRef<HTMLButtonElement>(null)
  const [action, edit] = useState<Action>()
  const [query, search] = useState('')
  const [limit, more] = useState(12)
  const [trash, toggle] = useState(false)
  const { tags } = s.lib
  const live = activeTags(tags)
  const removed = (tags?.length ?? 0) - live.length
  const trashed = !!removed && trash
  useEffect(() => {
    if (!removed) toggle(false)
  }, [removed])
  const key = tagKey(query)
  const matches = useMemo(
    () => tags?.filter((t) => !!t.trashed === trashed && (!key || tagKey(t.name).includes(key))) ?? [],
    [tags, trashed, key]
  )
  if (!tags) return null
  return (
    <section className="tag-settings" ref={root}>
      <div className="tag-dialog-actions">
        <h3>
          {tr('Теги')} · {live.length}
        </h3>
        <Button ref={create} size="sm" variant="outline" onClick={() => edit({ mode: 'create' })}>
          <Plus />
          {tr('Новый тег')}
        </Button>
      </div>
      {!!tags.length && (
        <>
          <div className="tag-dialog-actions">
            <Input
              aria-label={tr('Поиск тегов')}
              placeholder={tr('Поиск тегов')}
              value={query}
              onChange={(e) => {
                search(e.target.value)
                more(12)
              }}
            />
            {!!removed && (
              <Button
                variant="ghost"
                aria-pressed={trashed}
                onClick={() => {
                  toggle(!trash)
                  more(12)
                  search('')
                }}
              >
                <Trash2 />
                {tr('Корзина')} · {removed}
              </Button>
            )}
          </div>
          <div className="tag-rows">
            {matches.slice(0, limit).map((tag) => (
              <div className="tag-row" key={tag.id} data-tag-id={tag.id}>
                {trashed ? (
                  <TagDot color={tag.color} />
                ) : (
                  <button
                    type="button"
                    className="tag-color-button"
                    title={tr('Цвет тега') + ' · ' + tag.name}
                    aria-label={tr('Цвет тега') + ' · ' + tag.name}
                    onClick={() => edit({ mode: 'edit', tag, focus: 'color' })}
                  >
                    <TagDot color={tag.color} />
                  </button>
                )}
                <button
                  type="button"
                  className="tag-name-button"
                  title={tag.name}
                  onClick={() => edit({ mode: trashed ? 'restore' : 'edit', tag })}
                >
                  <bdi>{tag.name}</bdi>
                  <span className="muted">{usage(tag)}</span>
                </button>
                {trashed ? (
                  <Button variant="outline" size="sm" onClick={() => edit({ mode: 'restore', tag })}>
                    <Undo2 />
                    {tr('Восстановить')}
                  </Button>
                ) : (
                  <Menu
                    label={tr('Действия ·') + ' ' + tag.name}
                    items={[
                      { name: tr('Изменить тег'), icon: <PenLine />, on: () => edit({ mode: 'edit', tag }) },
                      {
                        name: tr('Цвет тега'),
                        icon: <Palette />,
                        on: () => edit({ mode: 'edit', tag, focus: 'color' }),
                      },
                      live.length > 1 && {
                        name: tr('Объединить теги'),
                        icon: <Merge />,
                        on: () => edit({ mode: 'merge', tag }),
                      },
                      'line',
                      {
                        name: tr('Удалить тег'),
                        warn: true,
                        icon: <Trash2 />,
                        on: () => edit({ mode: 'delete', tag }),
                      },
                    ]}
                  />
                )}
              </div>
            ))}
            {!matches.length && <p className="muted">{tr('Ничего не найдено')}</p>}
            {matches.length > limit && (
              <Button size="sm" variant="ghost" onClick={() => more(limit + 24)}>
                {tr('Ещё')}
              </Button>
            )}
          </div>
        </>
      )}
      {action && (
        <TagEditor
          s={s}
          action={action}
          close={() => edit(undefined)}
          restoreFocus={(event) => {
            // Radix can move focus to the parent dialog after the old row
            // disappears. That is a fallback, not a new user-selected target.
            if (document.activeElement !== root.current?.closest('[role=dialog]')) keepActiveFocus(event)
            if (event.defaultPrevented) return
            event.preventDefault()
            const row =
              'tag' in action
                ? root.current?.querySelector<HTMLButtonElement>(
                    '[data-tag-id="' +
                      action.tag.id +
                      '"] ' +
                      (action.mode === 'edit' && action.focus === 'color'
                        ? '.tag-color-button'
                        : '.tag-name-button')
                  )
                : undefined
            ;(row ?? create.current)?.focus()
          }}
        />
      )}
    </section>
  )
}
