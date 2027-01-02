import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { Check, ChevronDown, LoaderCircle, Plus, Presentation, Search, Star, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { boardCatalog, boardGroups, favoriteBoardIds, type BoardEntry } from './boardCatalog'
import { language, tr } from './i18n.ts'
import { cn } from './lib/utils'
import type { BoardInfo, Library as LibraryData } from './model'
import './boardDirectory.css'

const updated = 'polka:board-favorites'
function watchFavorites(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener(updated, listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener(updated, listener)
  }
}

function useFavorites(lib: LibraryData) {
  const key = 'polka.favoriteBoards.' + lib.identity
  function read() {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const raw = useSyncExternalStore(watchFavorites, read)
  const valid = useMemo(() => new Set(lib.boards?.map((b) => b.id)), [lib.boards])
  const stars = useMemo(() => favoriteBoardIds(raw, valid), [raw, valid])
  function toggle(id: number) {
    const next = favoriteBoardIds(read(), valid)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      window.dispatchEvent(new Event(updated))
    } catch {
      toast.error(tr('Не удалось сохранить избранное'))
    }
  }
  return { stars, toggle }
}

type DirectoryProps = {
  lib: LibraryData
  active: number
  visit: (board: BoardInfo) => void
  scope: number
  create?: (name: string) => void
  placement?: { last: number; pending?: number }
}

export function BoardFilter({
  label,
  input,
  query,
  search,
  autoFocus = true,
}: {
  label: string
  input: RefObject<HTMLInputElement | null>
  query: string
  search: (value: string) => void
  autoFocus?: boolean
}) {
  return (
    <div className="drawer-search">
      <Search />
      <Input
        ref={input}
        autoFocus={autoFocus}
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {!!query && (
        <button
          type="button"
          aria-label={tr('Очистить фильтр')}
          onClick={() => {
            search('')
            input.current?.focus()
          }}
        >
          <X />
        </button>
      )}
    </div>
  )
}

export function BoardDirectory({ lib, active, visit, scope, create, placement }: DirectoryProps) {
  const { stars, toggle } = useFavorites(lib)
  const locale = language()
  const entries = useMemo(
    () => boardCatalog(lib.boards ?? [], lib.folders, tr('Все материалы'), tr('Входящие'), locale),
    [lib.boards, lib.folders, locale]
  )
  const [query, search] = useState('')
  const id = !create && /^#\d+$/.test(query.trim()) ? Number(query.trim().slice(1)) : 0
  const { favorites, local, others } = boardGroups(
    id ? entries.filter((entry) => entry.board.id === id) : entries,
    stars,
    id ? '' : query,
    scope
  )
  const recent: BoardEntry[] = []
  if (placement?.last) {
    for (const group of [favorites, local, others]) {
      const index = group.findIndex(({ board }) => board.id === placement.last)
      if (index >= 0) recent.push(...group.splice(index, 1))
    }
  }
  const first = recent[0] ?? favorites[0] ?? local[0] ?? others[0]
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const restoreStar = useRef(0)

  useEffect(() => {
    const id = restoreStar.current
    if (!id) return
    restoreStar.current = 0
    list.current?.querySelector<HTMLButtonElement>('[data-board-id="' + id + '"] .board-star')?.focus()
  }, [stars])

  function choose(board: BoardInfo) {
    if (!placement) search('')
    visit(board)
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
      return
    if (placement && e.repeat && e.key === 'Enter') {
      e.preventDefault()
      return
    }
    if (!placement && e.key === 'Escape' && query) {
      e.stopPropagation()
      e.preventDefault()
      search('')
      input.current?.focus()
      return
    }
    const field = e.target === input.current
    if (field && e.key === 'Enter' && first) {
      e.stopPropagation()
      e.preventDefault()
      // Enter can navigate directly. A write needs a second, explicit choice.
      if (placement) list.current?.querySelector<HTMLButtonElement>('.tree-target')?.focus()
      else choose(first.board)
      return
    }
    if (!field && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const row = (e.target as HTMLElement).closest('.board-entry')
      const target = row?.querySelector<HTMLButtonElement>(
        e.key === 'ArrowLeft' ? '.tree-target' : '.board-star'
      )
      if (target) {
        e.preventDefault()
        e.stopPropagation()
        target.focus()
      }
      return
    }
    if (
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ||
      (field && (e.key === 'Home' || e.key === 'End'))
    )
      return
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('.tree-target, .board-new')
    )
    if (!buttons.length) return
    const row = (e.target as HTMLElement).closest('.board-entry')
    const index = buttons.indexOf(
      row?.querySelector<HTMLButtonElement>('.tree-target') ?? (e.target as HTMLButtonElement)
    )
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Home') buttons[0].focus()
    else if (e.key === 'End' || (field && e.key === 'ArrowUp')) buttons.at(-1)?.focus()
    else if (e.key === 'ArrowUp' && index === 0) input.current?.focus()
    else buttons[(index + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus()
  }

  function row({ board, parent }: BoardEntry) {
    const { id, name } = board
    const current = active === id
    const starred = stars.has(id)
    const title = starred ? tr('Убрать из избранного') : tr('Добавить в избранное')
    const open = () => choose(board)
    const star = () => toggle(id)
    return (
      <div
        key={id}
        role="none"
        className={cn('board-entry tree-line tree-board', current && 'current')}
        data-board-id={id}
      >
        <div className="board-label" role="none">
          <button
            className="tree-target"
            aria-description={create ? parent : parent + ' · #' + id}
            aria-current={current ? 'page' : undefined}
            role="menuitem"
            title={name + '\n' + parent}
            aria-disabled={placement?.pending !== undefined || undefined}
            onClick={open}
          >
            {placement?.pending === id ? (
              <LoaderCircle className="animate-spin" />
            ) : current ? (
              <Check />
            ) : (
              <Presentation />
            )}
            <span>{name}</span>
          </button>
          <small aria-hidden="true">
            {parent}
            {!create && ' · #' + id}
          </small>
        </div>
        {!placement && (
          <button
            type="button"
            className="board-star"
            aria-label={title + ' · ' + name}
            aria-description={parent}
            title={title}
            role="menuitemcheckbox"
            aria-checked={starred}
            onClick={(event) => {
              if (event.detail === 0) restoreStar.current = id
              star()
            }}
          >
            <Star fill={starred ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    )
  }
  function group(items: BoardEntry[], section: 'favorites' | 'local' | 'other' | 'recent', label: string) {
    if (!items.length) return null
    return (
      <div className="board-group" data-group={section} role="group" aria-label={label}>
        <div className="board-group-name" aria-hidden="true">
          {label}
        </div>
        {items.map(row)}
      </div>
    )
  }
  return (
    <section className="board-directory" aria-label={tr('Доски')} onKeyDown={keys}>
      {!!entries.length && (
        <BoardFilter
          input={input}
          label={tr('Найти доску')}
          autoFocus={!create || !!placement}
          query={query}
          search={search}
        />
      )}
      {!first && !!entries.length && (
        <p className="tree-empty" role="status">
          {tr('Ничего не найдено')}
        </p>
      )}
      <div className="board-results" ref={list} role="menu" aria-label={tr('Доски')}>
        {group(recent, 'recent', tr('Последняя доска'))}
        {group(favorites, 'favorites', tr('Избранное'))}
        {group(local, 'local', tr('В этой папке'))}
        {group(others, 'other', tr('Другие доски'))}

        {create && (
          <button
            type="button"
            className="board-new"
            role="menuitem"
            disabled={placement?.pending !== undefined}
            onClick={() => create(query.trim())}
          >
            <Plus />
            {tr('Новая доска')}
          </button>
        )}
      </div>
    </section>
  )
}

export function BoardSwitcher({
  name,
  visit,
  create,
  ...props
}: DirectoryProps & {
  name: string
  create: () => void
}) {
  const [open, show] = useState(false)
  const after = useRef<() => void>(undefined)
  function finish(action: () => void) {
    after.current = action
    show(false)
  }
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={tr('Выбрать доску ·') + ' ' + name}
          className="board-chooser"
        >
          <span className="truncate">{name}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={9}
        collisionPadding={10}
        className="board-switcher"
        aria-label={tr('Доски')}
        onEscapeKeyDown={(e) => {
          if (e.target instanceof HTMLInputElement && e.target.value) e.preventDefault()
        }}
        onCloseAutoFocus={(e) => {
          const action = after.current
          if (!action) return
          after.current = undefined
          e.preventDefault()
          action()
        }}
      >
        <BoardDirectory {...props} visit={(b) => finish(() => visit(b))} create={() => finish(create)} />
      </PopoverContent>
    </Popover>
  )
}
