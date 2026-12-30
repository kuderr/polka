import { tr } from './i18n.ts'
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
  MoreHorizontal,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
import type { Store } from './useLibrary'
type Node = React.ReactNode
export type Action = {
  name: string
  icon?: Node
  on: () => void
  warn?: boolean
  checked?: boolean
  disabled?: boolean
}
export type Actions = (Action | false | null | 'line')[]
export type Panel =
  | { type: 'add' | 'settings' | 'collect' | 'pickItems' }
  | { type: 'folder'; folder?: FolderT; parent: number }
  | { type: 'plan'; plan?: { name: string; id: number } }
  | { type: 'move' | 'pickPlan' | 'remove'; ids: number[] }
  | { type: 'deleteFolder' | 'deletePlan'; id: number }
  | { type: 'detail'; id: number }
  | { type: 'uses'; id: number; back?: boolean }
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
  onClick: () => void
  className?: string
  disabled?: boolean
}) {
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        onClick={onClick}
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
}: {
  children?: Node
  items: Actions
  label?: string
  className?: string
  open?: boolean
  onOpenChange?: (o: boolean) => void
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
        onCloseAutoFocus={(event) => {
          // A command may have opened a new dialog before this menu finished its exit transition.
          if (document.activeElement?.closest('[role="dialog"][data-state="open"]')) event.preventDefault()
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {items.map((it, i) =>
          !it ? null : it === 'line' ? (
            <DropdownMenuSeparator key={i} />
          ) : (
            <DropdownMenuItem
              disabled={it.disabled}
              key={i}
              variant={it.warn ? 'destructive' : 'default'}
              onSelect={() => setTimeout(it.on, 0)}
            >
              {it.icon}
              {it.name}
              {it.checked && <Check className="ml-auto" />}
            </DropdownMenuItem>
          )
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
export const ModalVisible = React.createContext(true)
export function Modal({
  title,
  close,
  children,
  width,
  description,
  onKeyDownCapture,
}: {
  title: string
  close: () => void
  children: Node
  width?: string
  description?: string
  onKeyDownCapture?: React.KeyboardEventHandler<HTMLDivElement>
}) {
  return (
    <Dialog
      open={React.useContext(ModalVisible)}
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        onKeyDownCapture={onKeyDownCapture}
        className={cn('rounded-2xl p-5 sm:p-6 max-h-[92dvh] overflow-y-auto gap-4', width)}
      >
        <DialogTitle className="pr-7 text-base tracking-[-.02em] wrap-anywhere">{title}</DialogTitle>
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
}: {
  folders: FolderT[]
  value: number
  change: (n: number) => void
  root?: string
  exclude?: Set<number>
  wide?: boolean
}) {
  return (
    <label className={cn('folder-select', wide && 'wide')}>
      {value ? <Folder /> : <Inbox />}
      <select aria-label={tr('Папка')} value={value} onChange={(e) => change(Number(e.target.value))}>
        <option value="0">{root}</option>
        {tree(folders)
          .filter((f) => !exclude?.has(f.id))
          .map((f) => (
            <option key={f.id} value={f.id}>
              {'　'.repeat(Math.min(f.depth, 10))}
              {f.depth ? '↳ ' : ''}
              {f.name}
            </option>
          ))}
      </select>
      <ChevronDown />
    </label>
  )
}
export function Navigator({ s, show }: { s: Store; show: Show }) {
  const { place: p, lib } = s
  const [open, setOpen] = useState(false),
    [filter, setFilter] = useState('')
  const [expanded, expand] = useState<Set<number>>(new Set())
  function nav(place: Place, icon: Node, depth = 0) {
    const name = label(lib, place)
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
          {lib.folders.length + lib.plans.length > 7 && (
            <Input
              placeholder={tr('Найти папку или список')}
              aria-label={tr('Найти папку или список')}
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
      {path.length > 0 && (
        <div className="crumbs">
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
        </div>
      )}
    </div>
  )
}
export function RemoteImage({
  hash,
  api,
  alt = '',
  large = false,
}: {
  hash: string
  api: Api
  alt?: string
  large?: boolean
}) {
  const img = useRef<HTMLImageElement>(null)
  const [src, setSrc] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    let active = true,
      url = '',
      started = false
    const load = () => {
      if (started) return
      started = true
      api
        .media(hash, abort.signal)
        .then((b) => {
          if (active) {
            url = URL.createObjectURL(b)
            setSrc(url)
          }
        })
        .catch(() => {})
    }
    const node = img.current
    const observer = new IntersectionObserver(
      (entries) => {
        // Zoom to fit can hide and reveal a board preview in the same frame.
        // This observer tracks one image, so use its latest visibility.
        if (entries.at(-1)?.isIntersecting) {
          load()
          observer.disconnect()
        }
      },
      { rootMargin: '320px' }
    )
    if (large) load()
    else if (node) observer.observe(node)
    return () => {
      active = false
      abort.abort()
      observer.disconnect()
      if (url) URL.revokeObjectURL(url)
    }
  }, [hash, api, large])
  return (
    <img
      ref={img}
      src={src || undefined}
      alt={alt}
      decoding="async"
      draggable={false}
      className={cn('remote', !src && 'opacity-0')}
    />
  )
}
function TypeFile({ i }: { i: Item }) {
  const ext = i.filename.toLowerCase().split('.').at(-1) ?? ''
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return <FileAudio />
  if (['mp4', 'mkv', 'mov', 'webm'].includes(ext)) return <FileVideo />
  return i.kind === 'image' ? <FileImage /> : ext === 'pdf' || ext === 'txt' ? <FileText /> : <File />
}
export function Preview({
  it: i,
  api,
  large = false,
  small = false,
}: {
  it: Item
  api: Api
  large?: boolean
  small?: boolean
}) {
  const pending = i.state === 'fetching' || i.state === 'pending'
  const summary = !i.cover && !small && i.kind === 'link' ? excerpt(i) : ''
  const variant = i.folder ? i.folder % 5 : domain(i.url).length % 5
  return (
    <div className={cn('preview', i.kind, !i.cover && 'fallback', large && 'large', small && 'small')}>
      {i.cover ? (
        <RemoteImage key={i.cover} api={api} hash={i.cover} alt="" large={large} />
      ) : i.kind === 'note' ? (
        small ? (
          <FileText />
        ) : (
          <span className="note-text">{i.body || i.title}</span>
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
      ) : (
        <div className="file-art">
          <TypeFile i={i} />
          {!small && <span>{source(i)}</span>}
        </div>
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
