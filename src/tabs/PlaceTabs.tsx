import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Check,
  ClipboardList,
  Folder,
  History,
  Inbox,
  Library,
  ListFilter,
  Plus,
  Presentation,
  Search,
  SquarePlus,
  Trash2,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tr } from '../i18n'
import { native } from '../api'
import { alias } from '../model'
import { Hint } from '../ui'
import { displayKeys, tabIndex, tabModifier, tabNumbers, useShortcuts, withShortcut } from '../shortcuts'
import { keyOf, type Entry, type Location } from './places'
import type { PlaceTabs } from './usePlaceTabs'
import './places.css'

function PlaceIcon({ to }: { to: Location }) {
  if (to.type === 'collection') return <ListFilter aria-hidden />
  const Icon =
    to.type === 'board'
      ? Presentation
      : to.type === 'folder'
        ? Folder
        : to.type === 'plan'
          ? ClipboardList
          : to.type === 'trash'
            ? Trash2
            : to.type === 'inbox'
              ? Inbox
              : Library
  return <Icon aria-hidden />
}
function title(entry: Entry) {
  return [entry.name, entry.parent].filter(Boolean).join(' · ')
}

export function TabActions({ model }: { model: PlaceTabs }) {
  if (!model.allowed) return null
  const last = model.tabs.closed[0]
  const restore = tr('Открыть закрытую вкладку')
  const description = last && model.directory ? ' · ' + title(model.directory.describe(last.to)) : ''
  return (
    <div className="place-actions">
      <Hint label={withShortcut(tr('Новая вкладка'), 'newTab')}>
        <Button
          className="place-new"
          size="icon"
          variant="ghost"
          aria-haspopup="dialog"
          aria-label={tr('Новая вкладка')}
          onClick={() => model.pick(true)}
        >
          {model.multiple ? <Plus /> : <SquarePlus />}
        </Button>
      </Hint>
      {last && (
        <Hint label={restore + description + (native ? ' · ' + displayKeys('Mod+Shift+KeyT') : '')}>
          <Button
            size="icon"
            variant="ghost"
            aria-label={restore}
            aria-description={description.slice(3)}
            onClick={() => model.restore()}
          >
            <History />
          </Button>
        </Hint>
      )}
    </div>
  )
}

export function TabStrip({ model }: { model: PlaceTabs }) {
  const { tabs, active, open, close } = model
  const keys = useShortcuts()
  const numbers = native ? tabNumbers(keys) : []
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    strip.current
      ?.querySelector('[aria-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, tabs.open.length])
  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (
      event.altKey ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    )
      return
    const total = tabs.open.length
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? total - 1
          : event.key === 'ArrowLeft'
            ? (index - 1 + total) % total
            : event.key === 'ArrowRight'
              ? (index + 1) % total
              : undefined
    if (next !== undefined) {
      event.preventDefault()
      strip.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) close(keyOf(tabs.open[index].to))
    }
  }
  const entries = tabs.open.map(({ to }) => model.directory!.describe(to))
  return (
    <div className="place-strip">
      <div className="place-tabs" ref={strip} role="tablist" aria-label={tr('Вкладки')}>
        {entries.map((entry, index) => {
          const selected = entry.key === active
          const sameName = entries.some((other) => other !== entry && other.name === entry.name)
          const label = sameName ? title(entry) : entry.name
          const dismiss = tr('Закрыть вкладку') + ' · ' + label
          const digits = numbers.filter((n) => tabIndex(n, entries.length) === index)
          return (
            <div
              className="place-tab"
              role="presentation"
              key={entry.key}
              data-active={selected || undefined}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault()
              }}
              onAuxClick={(e) => {
                if (e.button === 1) close(entry.key)
              }}
            >
              <button
                role="tab"
                id={selected ? 'place-active' : undefined}
                aria-selected={selected}
                aria-controls="place-view"
                aria-description={sameName ? undefined : entry.parent}
                aria-keyshortcuts={digits.map((n) => tabModifier + '+' + n).join(' ') || undefined}
                tabIndex={selected ? 0 : -1}
                title={title(entry) + (digits.length ? ' · ' + displayKeys('Mod+Digit' + digits[0]) : '')}
                onClick={() => open(entry.to)}
                onKeyDown={(e) => key(e, index)}
              >
                <PlaceIcon to={entry.to} />
                <span dir="auto">{label}</span>
              </button>
              <button
                className="place-close"
                tabIndex={-1}
                aria-label={dismiss}
                title={dismiss + (native && selected ? ' · ' + displayKeys('Mod+KeyW') : '')}
                onClick={() => close(entry.key)}
              >
                <X />
              </button>
            </div>
          )
        })}
      </div>
      <TabActions model={model} />
    </div>
  )
}

type Filter = 'all' | 'folder' | 'board' | 'closed'
export function TabPicker({ model }: { model: PlaceTabs }) {
  const { tabs, picker, pick, directory } = model
  const entries = useMemo(() => directory!.choices(), [directory])
  const [query, search] = useState('')
  const [filter, choose] = useState<Filter>('all')
  const [index, highlight] = useState(0)
  const [limit, extend] = useState(60)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const scrollToChoice = useRef(false)
  const listId = useId()
  const filters: [Filter, string][] = [
    ['all', tr('Все')],
    ['folder', tr('Папки')],
    ['board', tr('Доски')],
  ]
  if (tabs.closed.length) filters.push(['closed', tr('Недавно закрытые')])
  const history = filter === 'closed'
  const results = useMemo(() => {
    const words = alias(query.trim()).split(/\s+/).filter(Boolean)
    const source = history ? tabs.closed.map(({ to }) => directory!.describe(to)) : entries
    return source.filter((entry) => {
      if (!history && filter !== 'all' && entry.to.type === 'collection') return false
      if (!history && filter !== 'all' && (filter === 'board') !== (entry.to.type === 'board')) return false
      const terms = 'terms' in entry ? (entry.terms as string) : alias(title(entry))
      return words.every((word) => terms.includes(word))
    })
  }, [entries, query, filter, history, directory, tabs.closed])
  const current = Math.max(0, Math.min(index, results.length - 1))
  const selected = results[current]
  const opened = new Set(tabs.recent)
  function change(text: string, type = filter) {
    choose(type)
    search(text)
    highlight(0)
    extend(60)
    if (list.current) list.current.scrollTop = 0
    input.current?.focus()
  }
  function select(entry: Entry) {
    pick(false)
    if (history) model.restore(entry.to)
    else model.open(entry.to)
  }
  function key(event: KeyboardEvent<HTMLInputElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !selected
    )
      return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) select(selected)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      if (next >= limit) extend(next + 60)
      scrollToChoice.current = true
      highlight(next)
    }
  }
  useLayoutEffect(() => {
    if (scrollToChoice.current) list.current?.children[current]?.scrollIntoView({ block: 'nearest' })
    scrollToChoice.current = false
  }, [current, results])
  return (
    <Dialog open={picker} onOpenChange={pick}>
      <DialogContent
        aria-describedby={undefined}
        className="place-picker"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          input.current?.focus()
        }}
        onEscapeKeyDown={(event) => {
          if (event.isComposing || event.keyCode === 229) event.preventDefault()
        }}
      >
        <DialogTitle>{tr('Новая вкладка')}</DialogTitle>
        <div className="place-field">
          <Search />
          <Input
            ref={input}
            role="combobox"
            aria-expanded
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={selected ? listId + '-' + current : undefined}
            aria-label={tr('Найти папку или доску')}
            placeholder={tr('Найти папку или доску')}
            value={query}
            onChange={(e) => change(e.target.value)}
            onKeyDown={key}
          />
        </div>
        <div className="place-types" role="group" aria-label={tr('Папки и доски')}>
          {filters.map(([type, name]) => (
            <button
              type="button"
              key={type}
              aria-pressed={type === filter}
              onClick={() => change(query, type)}
            >
              {type === 'closed' && <History />} {name}
            </button>
          ))}
        </div>
        <div
          className="place-options"
          ref={list}
          id={listId}
          role="listbox"
          aria-label={tr('Папки и доски')}
          onScroll={({ currentTarget: el }) => {
            if (limit < results.length && el.scrollTop + el.clientHeight > el.scrollHeight - 200)
              extend(limit + 60)
          }}
        >
          {results.slice(0, limit).map((entry, i) => (
            <button
              role="option"
              tabIndex={-1}
              key={entry.key}
              id={listId + '-' + i}
              aria-setsize={results.length}
              aria-posinset={i + 1}
              aria-selected={i === current}
              aria-label={entry.name}
              aria-description={[entry.parent, opened.has(entry.key) && tr('Уже открыта')]
                .filter(Boolean)
                .join(' · ')}
              title={title(entry)}
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse') highlight(i)
              }}
              onClick={() => select(entry)}
            >
              <PlaceIcon to={entry.to} />
              <span>
                <span dir="auto">{entry.name}</span>
                {entry.parent && <small dir="auto">{entry.parent}</small>}
              </span>
              {opened.has(entry.key) && (
                <span className="place-open">
                  <Check />
                  {tr('Уже открыта')}
                </span>
              )}
            </button>
          ))}
          {!selected && (
            <p className="tree-empty" role="status">
              {tr('Ничего не найдено')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
