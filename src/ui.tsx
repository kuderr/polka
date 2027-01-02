import { tr } from './i18n.ts'
import { filePoster } from './posters'
import { mediaType } from './mediaType'
import { FilePoster } from './FilePoster'
import { rememberRatio } from './imageMetrics'
import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  Globe2,
  Inbox,
  Library,
  ListFilter,
  MoreHorizontal,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import {
  tree,
  chain,
  domain,
  all,
  label,
  source,
  excerpt,
  alias,
  type Item,
  type Place,
  type Folder as FolderT,
} from './model'
import { openLink, explain, type Api } from './api'
import { toast } from 'sonner'
import { cn } from './lib/utils'
import { MenuItems, keepActiveFocus, leaveMenuGroup } from './MenuItems'
import type { Store } from './useLibrary'
import type { TrashBoardTarget } from './TrashBoard'
import type { BoardTarget } from './TreeMove'
import type { CollectionPanel } from './Collections'
import type { Collections } from './useCollections'
import { collectionPlace } from './collectionRules'
import type { BoardPlacementTarget } from './BoardPlacement'
import type { BoardCardSequence } from './board/cardSequence'
import type { CardAnchor } from './markdown'
type Node = React.ReactNode
export type Action = {
  name: string
  hint?: string
  icon?: Node
  on: (focusOrigin?: Element | null) => void
  warn?: boolean
  shortcut?: string
  checked?: boolean
  disabled?: boolean
}
export type ActionGroup = { name: string; icon: Node; items: Actions }
export type Actions = (Action | ActionGroup | false | null | 'line')[]
export type CardTarget = {
  type: 'detail'
  id: number
  anchor?: CardAnchor
  reader?: string
  board?: BoardCardSequence
  browsed?: boolean
  focusOrigin?: Element | null
}
export type Panel =
  | { type: 'add' | 'pickItems' }
  | { type: 'importFolder'; files: File[]; parent: number }
  | { type: 'settings'; section?: 'shortcuts' }
  | { type: 'collect'; tags?: import('./model').TagAssignment }
  | { type: 'folder'; folder?: FolderT; parent: number; focusOrigin?: Element | null }
  | { type: 'plan'; plan?: { name: string; id: number } }
  | { type: 'move' | 'pickPlan' | 'remove'; ids: number[] }
  | { type: 'tags'; ids: number[] }
  | { type: 'deleteFolder' | 'deletePlan'; id: number }
  | CollectionPanel
  | TrashBoardTarget
  | BoardPlacementTarget
  | ({ type: 'moveBoard' } & BoardTarget)
  | CardTarget
  | { type: 'uses'; id: number }
  | null
export type Show = (p: Panel) => void
export function Hint({ label, children }: { label: string; children: Node }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
export function IconButton({
  label,
  children,
  onClick,
  className,
  disabled,
}: {
  label: string
  children: Node
  onClick: (origin: HTMLButtonElement) => void
  className?: string
  disabled?: boolean
}) {
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        onClick={(e) => onClick(e.currentTarget)}
        disabled={disabled}
        className={cn('text-muted-foreground', className)}
      >
        {children}
      </Button>
    </Hint>
  )
}
export function Menu({
  children,
  items,
  label = tr('Ещё'),
  className,
  open,
  onOpenChange,
  onCloseAutoFocus = keepActiveFocus,
}: {
  children?: Node
  items: Actions
  label?: string
  className?: string
  open?: boolean
  onOpenChange?: (o: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        {children ?? (
          <Button
            size="icon"
            variant="ghost"
            aria-label={label}
            className={cn('text-muted-foreground', className)}
          >
            <MoreHorizontal />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="min-w-52"
        align="end"
        sideOffset={5}
        collisionPadding={items.some((it) => it && it !== 'line' && 'items' in it) ? 8 : 0}
        onEscapeKeyDown={leaveMenuGroup}
        onCloseAutoFocus={onCloseAutoFocus}
        onClick={(e) => e.stopPropagation()}
      >
        <MenuItems items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
export function SearchStatus({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <div
      role="status"
      className="text-muted-foreground flex flex-wrap items-center justify-center gap-2 p-2 text-center text-sm wrap-anywhere"
    >
      {error || tr('Ищем в заметках…')}
      {error && (
        <Button type="button" size="sm" variant="outline" onClick={retry}>
          {tr('Повторить')}
        </Button>
      )}
    </div>
  )
}

export const ModalVisible = React.createContext(true)
// Keep the last committed open branch/props until Radix finishes its exit.
// Context still reaches the retained Dialog, so it can close naturally.
export function useExitSnapshot<T>(value: T, exiting: boolean) {
  const snapshot = React.useRef(value)
  React.useLayoutEffect(() => {
    if (!exiting) snapshot.current = value
  })
  return exiting ? snapshot.current : value
}
export function Modal({
  title,
  close,
  children,
  width,
  description,
  hideTitle = false,
  showCloseButton = true,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onKeyDownCapture,
  focusOrigin,
}: {
  title: string
  close: () => void
  children: Node
  width?: string
  description?: string
  hideTitle?: boolean
  showCloseButton?: boolean
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  onKeyDownCapture?: React.KeyboardEventHandler<HTMLDivElement>
  focusOrigin?: Element | null
}) {
  return (
    <Dialog
      focusOrigin={focusOrigin}
      open={React.useContext(ModalVisible)}
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        showCloseButton={showCloseButton}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        onKeyDownCapture={onKeyDownCapture}
        className={cn('rounded-2xl p-5 sm:p-6 max-h-[92dvh] overflow-y-auto gap-4', width)}
      >
        <DialogTitle className={hideTitle ? 'sr-only' : 'pr-7 text-base tracking-[-.02em] wrap-anywhere'}>
          {title}
        </DialogTitle>
        <DialogDescription className={description ? '' : 'sr-only'}>{description ?? title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  )
}
export function FolderSelect({
  folders,
  value,
  change,
  root = tr('Входящие'),
  exclude,
  wide = false,
  allowAll = false,
  board = false,
}: {
  folders: FolderT[]
  value: number
  change: (n: number) => void
  root?: string
  exclude?: Set<number>
  wide?: boolean
  allowAll?: boolean
  board?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(80)
  const selected =
    board && value === -1
      ? tr('Входящие')
      : allowAll && value === -1
        ? tr('Все материалы')
        : (folders.find((f) => f.id === value)?.name ?? (allowAll && value ? tr('Папка не найдена') : root))
  const icon = (id: number) =>
    id > 0 ? <Folder /> : (board ? id === 0 : id === -1) ? <Library /> : <Inbox />
  const choices = React.useMemo(() => {
    if (!open) return []
    const names = new Map(folders.map((f) => [f.id, f.name]))
    const inbox = board ? [{ id: -1, parent: 0, name: tr('Входящие'), depth: 0 }] : []
    const allItems = allowAll ? [{ id: -1, parent: 0, name: tr('Все материалы'), depth: 0 }] : []
    return [...allItems, { id: 0, parent: 0, name: root, depth: 0 }, ...inbox, ...tree(folders)]
      .filter((f) => !exclude?.has(f.id))
      .map((f) => ({ ...f, parentName: names.get(f.parent), match: alias(f.name) }))
  }, [open, folders, root, exclude, allowAll, board])
  const query = alias(search.trim())
  const matches = query ? choices.filter((f) => f.match.includes(query)) : choices
  const visible = matches.slice(0, limit)
  // Keep the current destination reachable on first open, even deep in a large tree.
  if (!query && value && !visible.some((f) => f.id === value)) {
    const current = choices.find((f) => f.id === value)
    if (current) visible.unshift(current)
  }
  function toggle(next: boolean) {
    setOpen(next)
    setSearch('')
    setLimit(80)
  }
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          role="combobox"
          aria-label={tr('Папка')}
          aria-description={selected}
          title={selected}
          className={cn('folder-select', wide && 'wide')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              toggle(true)
            }
          }}
        >
          {icon(value)}
          <span dir="auto">{selected}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="folder-options" align="start" collisionPadding={10} aria-label={tr('Папка')}>
        <Command label={tr('Папка')} shouldFilter={false} defaultValue={String(value)} loop>
          <CommandInput
            placeholder={tr('Поиск')}
            aria-label={tr('Поиск')}
            value={search}
            onValueChange={(q) => {
              setSearch(q)
              setLimit(80)
            }}
          />
          <CommandList
            label={tr('Папки')}
            onScroll={({ currentTarget: list }) => {
              if (matches.length > limit && list.scrollTop + list.clientHeight > list.scrollHeight - 200)
                setLimit(limit + 80)
            }}
          >
            <CommandEmpty>{tr('Ничего не найдено')}</CommandEmpty>
            {visible.map((f) => (
              <CommandItem
                key={f.id}
                value={String(f.id)}
                aria-label={f.name}
                aria-description={f.parentName}
                title={f.parentName ? f.parentName + ' / ' + f.name : f.name}
                style={{ paddingInlineStart: 9 + (query ? 0 : Math.min(f.depth, 5) * 14) }}
                onSelect={() => {
                  change(f.id)
                  toggle(false)
                }}
              >
                {icon(f.id)}
                <span className="min-w-0 flex-1" dir="auto">
                  {f.name}
                  {query && f.parentName && <small>{f.parentName}</small>}
                </span>
                {value === f.id && <Check className="folder-check" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
export function Navigator({ s, show, collections }: { s: Store; show: Show; collections: Collections }) {
  const { place: p, lib } = s
  const [open, setOpen] = useState(false),
    [filter, setFilter] = useState('')
  const [expanded, expand] = useState<Set<number>>(new Set())
  function nav(place: Place, icon: Node, depth = 0, name = label(lib, place)) {
    if (filter && !alias(name).includes(alias(filter))) return null
    return (
      <button
        key={place.type + place.id}
        style={{ paddingLeft: 10 + Math.min(depth, 6) * 14 }}
        className={cn('nav-row', p.type === place.type && p.id === place.id && 'current')}
        onClick={() => {
          s.go(place)
          setOpen(false)
        }}
      >
        {icon}
        <span className="truncate">{name}</span>
      </button>
    )
  }
  const path = p.type === 'folder' ? chain(lib.folders, p.id) : []
  const hasChildren = new Set(lib.folders.map((f) => f.parent))
  const rows = tree(lib.folders)
  const visible = new Set([0])
  return (
    <div className="nav-outer">
      <Popover
        open={open}
        onOpenChange={(v) => {
          setOpen(v)
          setFilter('')
          if (v) expand(new Set(path.map((f) => f.id)))
        }}
      >
        <PopoverTrigger asChild>
          <Button variant="ghost" className="brand min-w-0" aria-label={tr('Polka · Библиотека и проекты')}>
            <img width="27" height="27" alt="" src="/mark.svg" />
            <span>Polka</span>
            <ChevronDown className="text-muted-foreground size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={10}
          className="p-2 rounded-xl flex flex-col gap-1 w-[min(310px,calc(100vw-24px))] max-h-[80vh] overflow-y-auto"
        >
          {lib.folders.length + lib.plans.length + collections.rules.length > 7 && (
            <Input
              placeholder={collections.rules.length ? tr('Найти…') : tr('Найти папку или список')}
              aria-label={
                collections.rules.length
                  ? tr('Найти папку, список или подборку')
                  : tr('Найти папку или список')
              }
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          {nav(all, <Library />)}
          {nav({ type: 'inbox', id: 0 }, <Inbox />)}
          <div className="nav-head">
            {tr('Проекты')}
            <IconButton
              label={tr('Новый проект')}
              className="size-7"
              onClick={() => {
                setOpen(false)
                show({ type: 'folder', parent: 0 })
              }}
            >
              <Plus />
            </IconButton>
          </div>
          {rows.map((f) => {
            if (!filter && !visible.has(f.parent)) return null
            const shown = expanded.has(f.id)
            if (shown) visible.add(f.id)
            const link = nav({ type: 'folder', id: f.id }, <Folder />, f.depth)
            if (!link || !hasChildren.has(f.id) || filter) return link
            return (
              <div key={f.id} className="folder-nav-row">
                {link}
                <button
                  aria-label={(shown ? tr('Свернуть ·') + ' ' : tr('Развернуть ·') + ' ') + f.name}
                  aria-expanded={shown}
                  onClick={() => {
                    const n = new Set(expanded)
                    if (shown) n.delete(f.id)
                    else n.add(f.id)
                    expand(n)
                  }}
                >
                  {shown ? <ChevronDown /> : <ChevronRight />}
                </button>
              </div>
            )
          })}
          {!lib.folders.length && (
            <button
              className="nav-row"
              onClick={() => {
                setOpen(false)
                show({ type: 'folder', parent: 0 })
              }}
            >
              <Plus />
              {tr('Создать проект')}
            </button>
          )}
          {!!collections.rules.length && <div className="nav-head">{tr('Подборки')}</div>}
          {collections.rules.map((rule) =>
            nav(collectionPlace(collections.generation!, rule.id), <ListFilter />, 0, rule.name)
          )}
          <div className="nav-head">
            {tr('Списки изучения')}
            <IconButton
              label={tr('Новый список')}
              className="size-7"
              onClick={() => {
                setOpen(false)
                show({ type: 'plan' })
              }}
            >
              <Plus />
            </IconButton>
          </div>
          {lib.plans.map((pl) => nav({ type: 'plan', id: pl.id }, <ClipboardList />))}
          <div className="border-t my-1" />
          {nav({ type: 'trash', id: 0 }, <Trash2 />)}
          <button
            className="nav-row"
            onClick={() => {
              setOpen(false)
              show({ type: 'settings' })
            }}
          >
            <Settings2 />
            {tr('Настройки')}
          </button>
        </PopoverContent>
      </Popover>
      <nav className="crumbs" aria-label={tr('Библиотека')}>
        {path.length > 0 && (
          <>
            <ChevronRight />
            <button onClick={() => s.go(all)}>{tr('Проекты')}</button>
            {path.slice(-3, -1).map((f) => (
              <React.Fragment key={f.id}>
                <ChevronRight />
                <button className="truncate" onClick={() => s.go({ type: 'folder', id: f.id })}>
                  {f.name}
                </button>
              </React.Fragment>
            ))}
          </>
        )}
        <ChevronRight />
        <span aria-current="page" className="truncate">
          {collections.active?.name ?? label(lib, p)}
        </span>
      </nav>
    </div>
  )
}
export function RemoteImage({
  hash,
  api,
  alt = '',
  large = false,
  adaptive = false,
}: {
  hash: string
  api: Api
  alt?: string
  large?: boolean
  adaptive?: boolean
}) {
  const img = useRef<HTMLImageElement>(null)
  const [{ src, tile }, setImage] = useState({ src: '', tile: false })
  useEffect(() => {
    const node = img.current
    if (!node) return
    let request: AbortController | undefined
    let url = ''
    let full = false
    let resize: ResizeObserver | undefined
    let density: MediaQueryList | undefined
    const stopWatching = () => {
      resize?.disconnect()
      density?.removeEventListener('change', checkSize)
    }
    const load = (small: boolean) => {
      request?.abort()
      request = new AbortController()
      const { signal } = request
      api
        .media(hash, signal, small)
        .then((b) => {
          if (signal.aborted) return
          if (url) URL.revokeObjectURL(url)
          url = URL.createObjectURL(b)
          setImage({ src: url, tile: small })
        })
        .catch(() => {})
    }
    // Measure physical pixels before hover/entrance transforms. Once a tile
    // needs full resolution, keep it through subsequent layout changes.
    const checkSize = () => {
      if (full) return
      const ratio = window.devicePixelRatio || 1
      if (!adaptive || node.clientWidth * ratio > 350 || node.clientHeight * ratio > 184) {
        full = true
        stopWatching()
        load(false)
        return
      }
      if (!request) {
        load(true)
        resize = new ResizeObserver(checkSize)
        resize.observe(node)
      }
      if (!density?.matches) {
        density?.removeEventListener('change', checkSize)
        density = matchMedia(`(resolution: ${ratio}dppx)`)
        density.addEventListener('change', checkSize)
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        // Zoom to fit can hide and reveal a board preview in the same frame.
        // This observer tracks one image, so use its latest visibility.
        if (entries.at(-1)?.isIntersecting) {
          observer.disconnect()
          checkSize()
        }
      },
      { rootMargin: '320px' }
    )
    if (large) load(false)
    else observer.observe(node)
    return () => {
      full = true
      request?.abort()
      stopWatching()
      observer.disconnect()
      if (url) URL.revokeObjectURL(url)
    }
  }, [hash, api, large, adaptive])
  return (
    <img
      ref={img}
      src={src || undefined}
      onLoad={({ currentTarget: image }) => {
        if (!tile) rememberRatio(hash, image.naturalWidth, image.naturalHeight)
      }}
      alt={alt}
      decoding="async"
      draggable={false}
      className={cn('remote', !src && 'opacity-0')}
    />
  )
}
function TypeFile({ i }: { i: Item }) {
  const ext = i.filename.toLowerCase().split('.').at(-1) ?? ''
  const media = mediaType(ext)
  if (media.startsWith('audio/')) return <FileAudio />
  if (media.startsWith('video/') || ext === 'mkv') return <FileVideo />
  return i.kind === 'image' ? <FileImage /> : ext === 'pdf' || ext === 'txt' ? <FileText /> : <File />
}
// A line clamp still asks the browser to lay out the entire note. Keep the
// short visual preview bounded without splitting a UTF-16 surrogate pair.
function previewText(text: string) {
  if (text.length <= 1024) return text
  const end = text.charCodeAt(1023)
  return text.slice(0, end >= 0xd800 && end <= 0xdbff ? 1023 : 1024)
}
export function Preview({
  it: i,
  api,
  large = false,
  small = false,
  adaptive = false,
}: {
  it: Item
  api: Api
  large?: boolean
  small?: boolean
  adaptive?: boolean
}) {
  const poster = filePoster(i)
  const file =
    !i.cover && (i.kind === 'file' || i.kind === 'image') ? (
      <div className="file-art">
        <TypeFile i={i} />
        {!small && <span>{source(i)}</span>}
      </div>
    ) : null
  const pending = i.state === 'fetching' || i.state === 'pending'
  const summary = !i.cover && !small && i.kind === 'link' ? previewText(excerpt(i)) : ''
  const variant = i.folder ? i.folder % 5 : domain(i.url).length % 5
  return (
    <div className={cn('preview', i.kind, !i.cover && 'fallback', large && 'large', small && 'small')}>
      {i.cover ? (
        <RemoteImage key={i.cover} api={api} hash={i.cover} alt="" large={large} adaptive={adaptive} />
      ) : i.kind === 'note' ? (
        small ? (
          <FileText />
        ) : (
          <span className="note-text">{previewText(i.body || i.title)}</span>
        )
      ) : i.kind === 'link' ? (
        <div className={cn('link-art', summary && 'with-snippet')} data-variant={variant}>
          {summary ? (
            <span>{summary}</span>
          ) : (
            <>
              <Globe2 />
              {!small && <span>{source(i)}</span>}
            </>
          )}
        </div>
      ) : poster ? (
        <FilePoster api={api} file={poster}>
          {file}
        </FilePoster>
      ) : (
        file
      )}
      {pending && !small && <span className="pending" aria-label={tr('Получаем данные')} role="status" />}
    </div>
  )
}
export function SourceButton({ item: i }: { item: Item }) {
  if (!i.url) return null
  return (
    <Button onClick={() => openLink(i.url).catch((e) => toast.error(explain(e)))}>
      <ExternalLink />
      {tr('Открыть источник')}
    </Button>
  )
}
