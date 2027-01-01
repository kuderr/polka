import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Check, ChevronDown, Minus, Plus, Tags, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tr } from './i18n'
import { Modal, type Show } from './ui'
import { keepActiveFocus } from './MenuItems'
import { cn } from './lib/utils'
import type { Item, Tag, TagAssignment } from './model'
import type { Store } from './useLibrary'
import {
  activeTags,
  affectedItems,
  cleanTag,
  countTags,
  filteringTags,
  findTags,
  itemTags,
  noTagFilter,
  suggestTagQuery,
  tagIndex,
  tagKey,
  tagQuery,
  validTag,
  type TagChoice,
  type TagFilter,
} from './tags'
import './tags.css'

const empty: TagChoice = { ids: [], names: [] }

export function TagDot({ color }: { color?: string }) {
  return <span aria-hidden="true" className="tag-dot" style={{ backgroundColor: color || undefined }} />
}

export function TagSummary({ item, tags }: { item: Item; tags?: readonly Tag[] }) {
  const values = itemTags(item, tags)
  const first = values[0]
  if (!first) return null
  return (
    <span className="tag-summary" title={values.map((t) => t.name).join(' · ')}>
      <TagDot color={first.color} />
      <bdi>{first.name}</bdi>
      {values.length > 1 && <span>+{values.length - 1}</span>}
    </span>
  )
}

export function TagChips({
  item,
  tags,
  onSelect,
}: {
  item: Item
  tags?: readonly Tag[]
  onSelect?: (tag: Tag) => void
}) {
  const values = itemTags(item, tags)
  const [expandedItem, expand] = useState<number>()
  const firstExtra = useRef<HTMLButtonElement>(null)
  const expanded = item.id === expandedItem
  const limit = 4
  if (!values.length) return null
  return (
    <div className="tag-chips">
      {(expanded ? values : values.slice(0, limit)).map((tag, index) => {
        const content = (
          <>
            <TagDot color={tag.color} />
            <bdi>{tag.name}</bdi>
          </>
        )
        return onSelect ? (
          <button
            type="button"
            className="tag-chip"
            title={tag.name}
            key={tag.id}
            ref={index === limit ? firstExtra : undefined}
            onClick={() => onSelect(tag)}
          >
            {content}
          </button>
        ) : (
          <span className="tag-chip" key={tag.id} title={tag.name}>
            {content}
          </span>
        )
      })}
      {values.length > limit && (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="tag-more"
          aria-expanded={expanded}
          onClick={(event) => {
            expand(expanded ? undefined : item.id)
            if (!expanded && event.detail === 0) requestAnimationFrame(() => firstExtra.current?.focus())
          }}
        >
          {expanded ? tr('Свернуть') : tr('Ещё {count}', { count: values.length - limit })}
        </Button>
      )}
    </div>
  )
}

type Options = {
  tags: readonly Tag[]
  value: TagChoice
  allowCreate?: boolean
  disabled?: boolean
  counts?: ReadonlyMap<number, number>
  total?: number
  label?: string
  onChange: (selection: TagChoice) => void
}

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter((x) => x !== value) : [...values, value]
}

function TagList({ tags, value, onChange, allowCreate = false, disabled, counts, total, label }: Options) {
  const [query, search] = useState('')
  const [limit, more] = useState(50)
  const key = tagKey(query)
  const name = cleanTag(query)
  const exact = tagIndex(tags).byKey.get(key)
  const matches = useMemo(() => findTags(tags, query, limit + 1), [tags, query, limit])
  const visible = matches.slice(0, limit)
  const create =
    allowCreate && name && !exact && validTag(name) && !value.names.some((v) => tagKey(v) === key)
  function change(text: string) {
    search(text)
    more(50)
  }
  const addLabel = label ?? (allowCreate ? tr('Добавить тег') : tr('Поиск тегов'))
  return (
    <Command className="tag-command" label={addLabel} shouldFilter={false} loop>
      <CommandInput
        aria-label={addLabel}
        autoFocus
        placeholder={addLabel}
        value={query}
        onValueChange={change}
        disabled={disabled}
        autoComplete="off"
      />
      <CommandList
        label={tr('Теги')}
        onScroll={({ currentTarget: list }) => {
          if (matches.length > limit && list.scrollTop + list.clientHeight > list.scrollHeight - 100)
            more(limit + 50)
        }}
      >
        <CommandEmpty>
          {allowCreate && name && !validTag(name)
            ? tr('В названии тега может быть до 100 символов')
            : tr('Ничего не найдено')}
        </CommandEmpty>
        {visible.map((tag) => {
          const picked = value.ids.includes(tag.id)
          const count = counts ? (counts.get(tag.id) ?? 0) : tag.count
          const mixed = !!total && count > 0 && count < total
          const usage = total ? count + ' / ' + total : String(count)
          return (
            <CommandItem
              key={tag.id}
              value={String(tag.id)}
              aria-label={tag.name}
              title={tag.name}
              aria-checked={picked}
              aria-description={mixed ? tr('У части выбранных') + ' · ' + usage : usage}
              disabled={disabled}
              onSelect={() => {
                change('')
                onChange({ ...value, ids: toggle(value.ids, tag.id) })
              }}
            >
              <TagDot color={tag.color} />
              <bdi>{tag.name}</bdi>
              <span className="tag-count">{usage}</span>
              <span className="tag-state" aria-hidden="true">
                {picked ? <Check /> : mixed ? <Minus /> : null}
              </span>
            </CommandItem>
          )
        })}
        {create && (
          <CommandItem
            value="create"
            disabled={disabled}
            onSelect={() => {
              change('')
              onChange({ ...value, names: [...value.names, name] })
            }}
          >
            <Plus />
            <bdi>{tr('Создать «{name}»', { name })}</bdi>
          </CommandItem>
        )}
      </CommandList>
    </Command>
  )
}

function PickedTags({ tags, value, onChange, disabled }: Options) {
  const { byId } = tagIndex(tags)
  return (
    <>
      {value.ids.map((id) => {
        const tag = byId.get(id) ?? { name: tr('Тег недоступен'), color: '' }
        return (
          <button
            type="button"
            key={id}
            disabled={disabled}
            className="tag-chip"
            aria-label={tr('Снять тег «{name}»', { name: tag.name })}
            title={tag.name}
            onClick={() => onChange({ ...value, ids: toggle(value.ids, id) })}
          >
            <TagDot color={tag.color} />
            <bdi>{tag.name}</bdi>
            <X />
          </button>
        )
      })}
      {value.names.map((name) => (
        <button
          type="button"
          key={'new:' + name}
          disabled={disabled}
          className="tag-chip"
          aria-label={tr('Снять тег «{name}»', { name })}
          title={name}
          onClick={() => onChange({ ...value, names: toggle(value.names, name) })}
        >
          <Plus />
          <bdi>{name}</bdi>
          <X />
        </button>
      ))}
    </>
  )
}

export function TagPicker({ capture, ...props }: Options & { capture?: boolean }) {
  const [open, toggleOpen] = useState(false)
  const action = capture ? tr('Теги') : tr('Добавить тег')
  return (
    <div
      className="tag-chips"
      data-capture-tags={capture || undefined}
      data-capture-tags-open={(capture && open) || undefined}
    >
      <PickedTags {...props} />
      <Popover open={open && !props.disabled} onOpenChange={toggleOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="tag-picker-trigger"
            aria-label={action}
            disabled={props.disabled}
          >
            <Tags />
            {action}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="tag-popover"
          data-capture-tags={capture || undefined}
          onCloseAutoFocus={keepActiveFocus}
          align="start"
          collisionPadding={10}
          aria-label={action}
        >
          <TagList {...props} />
          <div className="tag-dialog-actions">
            <Button className="ml-auto" type="button" size="sm" onClick={() => toggleOpen(false)}>
              {tr('Готово')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

type Single = { id: number; name: string }
export function TagSelect({
  tags,
  value,
  onChange,
  allowCreate,
  label,
  disabled,
}: {
  tags: readonly Tag[]
  value: Single
  onChange: (value: Single) => void
  allowCreate?: boolean
  label: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const { byId } = tagIndex(tags)
  const tag = byId.get(value.id)
  // Keep the trigger focusable while the merge preview loads. Disabling the
  // native button here would drop focus when the menu returns it.
  return (
    <Popover open={open && !disabled} onOpenChange={(next) => setOpen(next && !disabled)}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={label}
          aria-description={tag?.name || value.name || undefined}
          className="tag-select"
          title={tag?.name || value.name || label}
          aria-disabled={disabled}
        >
          {tag && <TagDot color={tag.color} />}
          <bdi>{tag?.name || value.name || label}</bdi>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="tag-popover" align="start" collisionPadding={10} aria-label={label}>
        <TagList
          tags={tags}
          value={value.id ? { ids: [value.id], names: [] } : empty}
          allowCreate={allowCreate}
          onChange={({ ids, names }) => {
            const selected = byId.get(ids.at(-1) ?? 0)
            onChange(
              names.length
                ? { id: 0, name: names[0] }
                : selected
                  ? { id: selected.id, name: selected.name }
                  : { id: 0, name: '' }
            )
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

export function useCaptureTags(s: Store, disabled = false, initial?: TagAssignment) {
  const generation = s.lib.generation ?? s.lib.identity
  const [picked, set] = useState<{ generation?: string; value: TagChoice } | undefined>(() =>
    initial
      ? { generation, value: { ids: initial.tag_ids ?? [], names: initial.tag_names ?? [] } }
      : undefined
  )
  const value = picked && picked.generation === generation ? picked.value : empty
  return {
    fields:
      s.lib.tags && (value.ids.length || value.names.length)
        ? { tag_ids: value.ids, tag_names: value.names }
        : {},
    control: s.lib.tags && (
      <TagPicker
        key={generation}
        capture
        tags={s.lib.tags}
        value={value}
        onChange={(v) => set({ generation, value: v })}
        allowCreate
        disabled={disabled}
      />
    ),
    clear: () => set(undefined),
  }
}

export function useCardTags(s: Store, item: Item, editing: boolean, show: Show, disabled = false) {
  const { tags } = s.lib
  const [draft, setDraft] = useState<{ before: number[]; value: TagChoice }>()
  const generation = s.lib.generation ?? s.lib.identity
  useLayoutEffect(() => {
    const before = itemTags(item, tags).map((tag) => tag.id)
    setDraft(editing ? { before, value: { ids: before, names: [] } } : undefined)
  }, [editing, item.id, generation])
  const dirty = !!(
    editing &&
    tags &&
    draft &&
    (draft.value.names.length ||
      draft.before.length !== draft.value.ids.length ||
      draft.before.some((id) => !draft.value.ids.includes(id)))
  )
  return {
    dirty,
    fields:
      dirty && draft
        ? {
            mode: 'replace',
            tag_ids: draft.value.ids,
            tag_names: draft.value.names,
            previous_tag_ids: draft.before,
          }
        : {},
    control:
      tags &&
      (editing ? (
        draft && (
          <TagPicker
            tags={tags}
            value={draft.value}
            allowCreate
            disabled={disabled}
            onChange={(value) => setDraft({ ...draft, value })}
          />
        )
      ) : (
        <TagChips
          tags={tags}
          item={item}
          onSelect={
            disabled
              ? undefined
              : (tag) => {
                  show(null)
                  s.search(tagQuery(tag.name))
                  s.select(new Set())
                  window.scrollTo({ top: 0 })
                }
          }
        />
      )),
  }
}

export function TagDialog({ s, ids, close }: { s: Store; ids: number[]; close: () => void }) {
  const [remove, setRemove] = useState(false)
  const [value, set] = useState(empty)
  const [busy, work] = useState(false)
  const { tags, items } = s.lib
  const targets = useMemo(() => {
    const wanted = new Set(ids)
    return items.filter((item) => !item.trashed && wanted.has(item.id))
  }, [ids, items])
  const counts = useMemo(() => countTags(targets, tags), [targets, tags])
  const choices = useMemo(
    () => (remove ? activeTags(tags).filter((tag) => counts.has(tag.id)) : (tags ?? [])),
    [tags, remove, counts]
  )
  const changes = useMemo(() => affectedItems(targets, value, remove), [targets, value, remove])
  const obsolete =
    !tags || targets.length !== ids.length || value.ids.some((id) => !tagIndex(tags).byId.has(id))
  async function save() {
    if (busy || obsolete || !changes) return
    work(true)
    await s.run(
      () =>
        s.rpc('setMaterialTags', {
          ids,
          tag_ids: value.ids,
          tag_names: value.names,
          mode: remove ? 'remove' : 'add',
        }),
      (result) => {
        toast.success(tr('Изменено карточек · {count}', { count: result.count }))
        close()
      }
    )
    work(false)
  }
  return (
    <Modal title={tr('Теги')} close={() => !busy && close()} width="tag-dialog sm:max-w-md">
      <div className="tag-mode" role="group" aria-label={tr('Теги')}>
        {[false, true].map((mode) => (
          <button
            key={String(mode)}
            type="button"
            aria-pressed={mode === remove}
            disabled={busy}
            onClick={() => {
              if (mode !== remove) {
                setRemove(mode)
                set(empty)
              }
            }}
          >
            {mode ? tr('Снять') : tr('Добавить')}
          </button>
        ))}
      </div>
      <div className="tag-bulk">
        <TagList
          key={String(remove)}
          tags={choices}
          value={value}
          onChange={set}
          allowCreate={!remove}
          counts={counts}
          total={targets.length}
          disabled={busy}
        />
        {!!(value.ids.length || value.names.length) && (
          <div className="tag-chips">
            <PickedTags tags={choices} value={value} onChange={set} disabled={busy} />
          </div>
        )}
      </div>
      <div className="tag-dialog-actions">
        <span className="muted" role="status">
          {obsolete
            ? tr('Данные изменились. Открой окно заново.')
            : tr('Изменения затронут {count} из {total}', { count: changes, total: targets.length })}
        </span>
        <Button disabled={!changes || busy || obsolete} onClick={save}>
          {tr('Применить')}
        </Button>
      </div>
    </Modal>
  )
}

export function TagFilterButton({
  tags,
  items,
  value,
  onChange,
}: {
  tags?: readonly Tag[]
  items: readonly Item[]
  value: TagFilter
  onChange: (next: TagFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const counts = useMemo(() => (open ? countTags(items, tags) : undefined), [tags, open, items])
  const active = filteringTags(value)
  if (!tags || (!tags.some((tag) => !tag.trashed) && !active)) return null
  const names = value.ids
    .map((id) => tagIndex(tags).byId.get(id)?.name)
    .filter(Boolean)
    .join(' · ')
  const label = value.mode === 'untagged' ? tr('Без тегов') : names || tr('Теги')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={tr('Фильтр по тегам')}
          aria-description={active ? label : undefined}
          title={label}
          className={cn('tag-filter', active && 'active-filter')}
        >
          <Tags />
          <span>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="tag-popover"
        aria-label={tr('Фильтр по тегам')}
        onCloseAutoFocus={keepActiveFocus}
        align="end"
        collisionPadding={10}
      >
        <div className="tag-mode" role="group" aria-label={tr('Фильтр по тегам')}>
          {(['any', 'all', 'untagged'] as const).map((mode, i) => (
            <button
              type="button"
              key={mode}
              aria-pressed={value.mode === mode}
              onClick={() => onChange({ mode, ids: mode === 'untagged' ? [] : value.ids })}
            >
              {[tr('Любой'), tr('Все'), tr('Без тегов')][i]}
            </button>
          ))}
        </div>
        {value.mode !== 'untagged' && (
          <TagList
            tags={tags}
            value={{ ids: value.ids, names: [] }}
            onChange={({ ids }) => onChange({ ...value, ids })}
            counts={counts}
          />
        )}
        <div className="tag-dialog-actions">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!active}
            onClick={() => onChange(noTagFilter)}
          >
            {tr('Сбросить')}
          </Button>
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            {tr('Готово')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// A search field is also owned by its view (library, board or plan picker).
// Intercept only keys for an open completion list, leaving other shortcuts alone.
export function TagSuggestions({
  input,
  query,
  tags,
  onSelect,
}: {
  input: RefObject<HTMLInputElement | null>
  query: string
  tags?: readonly Tag[]
  onSelect: (query: string) => void
}) {
  const id = useId()
  const [dismissed, dismiss] = useState<string>()
  const [cursor, setCursor] = useState(-1)
  const options = useMemo(() => suggestTagQuery(query, tags), [query, tags])
  const open = !!options.length && dismissed !== query
  const root = useRef<HTMLDivElement>(null)
  function choose(index: number) {
    if (!options[index]) return
    onSelect(options[index].query)
    input.current?.focus()
  }
  useLayoutEffect(() => {
    setCursor(-1)
    dismiss(undefined)
  }, [query])
  useLayoutEffect(() => {
    const field = input.current
    if (!field || !open) return
    function key(event: KeyboardEvent) {
      if (
        event.target !== field ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      if (event.key === 'Escape') dismiss(query)
      else if (event.key === 'ArrowDown') setCursor((cursor + 1) % options.length)
      else if (event.key === 'ArrowUp') setCursor(cursor <= 0 ? options.length - 1 : cursor - 1)
      else if (event.key === 'Enter' && cursor >= 0) choose(cursor)
      else return
      event.preventDefault()
    }
    const hide = () => dismiss(query)
    // Dialog dismissal runs during document capture. Reserve Escape for the
    // completion list first, even when the field is inside a modal.
    window.addEventListener('keydown', key, true)
    field.addEventListener('blur', hide)
    field.setAttribute('role', 'combobox')
    field.setAttribute('aria-expanded', 'true')
    field.setAttribute('aria-autocomplete', 'list')
    field.setAttribute('aria-controls', id)
    if (cursor >= 0) {
      field.setAttribute('aria-activedescendant', id + '-' + cursor)
      root.current?.children[cursor]?.scrollIntoView({ block: 'nearest' })
    }
    return () => {
      window.removeEventListener('keydown', key, true)
      field.removeEventListener('blur', hide)
      for (const name of [
        'role',
        'aria-expanded',
        'aria-autocomplete',
        'aria-controls',
        'aria-activedescendant',
      ])
        field.removeAttribute(name)
    }
  })
  if (!open) return null
  return (
    <div id={id} ref={root} role="listbox" aria-label={tr('Теги')} className="tag-suggestions">
      {options.map(({ tag }, i) => (
        <button
          type="button"
          role="option"
          aria-label={tag.name}
          title={tag.name}
          aria-description={String(tag.count)}
          aria-selected={cursor === i}
          key={tag.id}
          id={id + '-' + i}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(i)}
        >
          <TagDot color={tag.color} />
          <bdi>{tag.name}</bdi>
          <span className="tag-count">{tag.count}</span>
        </button>
      ))}
    </div>
  )
}
