import { tr } from './i18n.ts'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  ChevronRight,
  ClipboardList,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Library,
  PanelLeftClose,
  PenLine,
  Plus,
  Presentation,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from './lib/utils'
import { Hint, IconButton, Menu, type Show, type Panel, type Actions } from './ui'
import { withShortcut } from './shortcuts.ts'
import {
  chain,
  alias,
  label,
  tree,
  dropped,
  all,
  type Place,
  type BoardInfo,
  type Destination,
} from './model'
import { acceptsMaterials, dragKind, dragIds } from './drag'
import type { Store } from './useLibrary'
import type { Draft } from './collect'

export const sidebarMedia = '(min-width: 930px)'
export function useWide() {
  const [wide, set] = useState(() => matchMedia(sidebarMedia).matches)
  useEffect(() => {
    const media = matchMedia(sidebarMedia)
    const change = () => set(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return wide
}
type Props = {
  s: Store
  show: Show
  wide: boolean
  open: boolean
  close: () => void
  paste: (files: Draft[], d: Destination) => void
  visit: (b: BoardInfo) => void
  activeBoard: number
  stopDrag: () => void
  visitShelf: (p: Place) => void
}
const clampWidth = (w: number) => Math.max(208, Math.min(w, Math.min(innerWidth * 0.36, 420)))
function readExpanded(key: string) {
  try {
    return new Set<number>(JSON.parse(localStorage.getItem(key) || '[]'))
  } catch {
    return new Set<number>()
  }
}
export function Sidebar(props: Props) {
  const { wide, close, open } = props
  const [width, resize] = useState(() => clampWidth(Number(localStorage.getItem('polka.sidewidth')) || 247))
  useEffect(() => {
    document.documentElement.style.setProperty('--drawer-width', width + 'px')
    localStorage.setItem('polka.sidewidth', String(width))
  }, [width])
  useEffect(() => {
    function fit() {
      if (matchMedia(sidebarMedia).matches) resize((w) => clampWidth(w))
    }
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  if (!wide)
    return (
      <Dialog open={open} onOpenChange={(v) => !v && close()}>
        <DialogContent className="drawer mobile-drawer" showCloseButton={false}>
          <DialogTitle className="sr-only">{tr('Библиотека')}</DialogTitle>
          <DialogDescription className="sr-only">{tr('Проекты, доски и списки')}</DialogDescription>
          <SidebarBody {...props} />
        </DialogContent>
      </Dialog>
    )
  return (
    <aside className="drawer desktop-drawer" aria-label={tr('Библиотека')} inert={!open} aria-hidden={!open}>
      <SidebarBody {...props} />
      <div
        role="separator"
        aria-label={tr('Ширина панели')}
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={Math.round(width)}
        aria-valuemin={208}
        aria-valuemax={Math.round(clampWidth(420))}
        className="drawer-handle"
        onDoubleClick={() => resize(247)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            resize(clampWidth(width + (e.key === 'ArrowRight' ? 12 : -12)))
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          document.body.classList.add('resizing-drawer')
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(clampWidth(e.clientX))
        }}
        onLostPointerCapture={() => document.body.classList.remove('resizing-drawer')}
      />
    </aside>
  )
}
function SidebarBody({ s, show, wide, close, open, paste, visit, visitShelf, activeBoard, stopDrag }: Props) {
  const { lib, place } = s
  const key = 'polka.expanded.' + lib.identity
  const [expanded, setExpanded] = useState(() => readExpanded(key))
  const [plans, setPlans] = useState(
    localStorage.getItem('polka.plans') !== 'closed' || place.type === 'plan'
  )
  const [projects, setProjects] = useState(true)
  const [filtering, setFiltering] = useState(false)
  const [query, search] = useState('')
  const [over, setOver] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const current = useRef<HTMLDivElement>(null)
  const q = alias(query.trim())
  const rows = useMemo(() => tree(lib.folders), [lib.folders])
  const children = new Set(lib.folders.map((f) => f.parent))
  const boardsByScope = useMemo(() => {
    const result = new Map<number, BoardInfo[]>()
    for (const b of lib.boards ?? []) {
      const group = result.get(b.scope) ?? []
      group.push(b)
      result.set(b.scope, group)
    }
    return result
  }, [lib.boards])
  for (const scope of boardsByScope.keys()) if (scope > 0) children.add(scope)
  const path =
    place.type === 'folder'
      ? chain(lib.folders, place.id)
          .map((f) => f.id)
          .join(',')
      : ''
  useEffect(() => {
    if (!open) return
    if (path) {
      setExpanded((prev) => new Set([...prev, ...path.split(',').map(Number)]))
      setProjects(true)
    }
    if (place.type === 'plan') setPlans(true)
    const t = requestAnimationFrame(() => current.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(t)
  }, [path, place, open, activeBoard])
  useEffect(() => localStorage.setItem(key, JSON.stringify([...expanded])), [expanded, key])
  useEffect(() => {
    if (!open) {
      setFiltering(false)
      search('')
      setOver('')
    }
  }, [open])
  useEffect(() => {
    if (!over.startsWith('folder')) return
    const id = Number(over.slice(6))
    if (!children.has(id) || expanded.has(id)) return
    const t = setTimeout(() => setExpanded((prev) => new Set([...prev, id])), 540)
    return () => clearTimeout(t)
  }, [over])
  function toggle(id: number, force?: boolean) {
    setExpanded((old) => {
      const next = new Set(old)
      if (force ?? !next.has(id)) next.add(id)
      else next.delete(id)
      return next
    })
  }
  function done() {
    if (!wide) close()
    setFiltering(false)
    search('')
  }
  function panel(p: Panel) {
    done()
    show(p)
  }
  function navigate(p: Place) {
    done()
    visitShelf(p)
  }
  function dropTarget(p: Place, key: string) {
    if (!['folder', 'plan', 'inbox'].includes(p.type)) return {}
    return {
      onDragOver: (e: DragEvent) => {
        if (!acceptsMaterials(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        stopDrag()
        e.dataTransfer.dropEffect =
          p.type === 'plan' || dragKind(e.dataTransfer) !== 'items' ? 'copy' : 'move'
        setOver(key)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver('')
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        setOver('')
        stopDrag()
        const ids = dragIds(e.dataTransfer)
        if (ids.length) {
          if (p.type === 'plan') void s.addPlan(ids, p.id)
          else void s.move(ids, p.id)
        } else if (!dragKind(e.dataTransfer)) {
          const data = dropped(e.dataTransfer)
          if (data.length)
            paste(data, { folder: p.type === 'folder' ? p.id : 0, plan: p.type === 'plan' ? p.id : 0 })
        }
      },
    }
  }
  function boardRows(scope: number, depth: number) {
    return boardsByScope
      .get(scope)
      ?.filter((b) => alias(b.name).includes(q))
      .map((b) => (
        <div
          key={'board' + b.id}
          className={cn('tree-line tree-board', activeBoard === b.id && 'current')}
          ref={activeBoard === b.id ? current : null}
          style={{ paddingLeft: Math.min(depth, 6) * 15 + 10 }}
        >
          <button
            className="tree-target"
            title={b.name}
            onClick={() => {
              done()
              visit(b)
            }}
            aria-current={activeBoard === b.id ? 'page' : undefined}
          >
            <Presentation />
            <span>{b.name}</span>
          </button>
        </div>
      ))
  }
  function nav(p: Place, icon: ReactNode, depth = 0) {
    const name = label(lib, p)
    const folder = p.type === 'folder' ? lib.folders.find((f) => f.id === p.id) : undefined
    const plan = p.type === 'plan' && p.id !== 1 ? lib.plans.find((f) => f.id === p.id) : undefined
    const key = p.type + p.id
    const has = !!folder && children.has(p.id)
    const open = expanded.has(p.id) || !!q
    const active = p.type === place.type && p.id === place.id && !s.query && !activeBoard
    const options: Actions = folder
      ? [
          {
            name: tr('Создать подпапку'),
            icon: <FolderPlus />,
            on: () => panel({ type: 'folder', parent: folder.id }),
          },
          {
            name: tr('Переименовать или перенести'),
            icon: <PenLine />,
            on: () => panel({ type: 'folder', parent: folder.parent, folder }),
          },
          'line',
          {
            name: tr('Удалить папку'),
            warn: true,
            icon: <Trash2 />,
            on: () => panel({ type: 'deleteFolder', id: p.id }),
          },
        ]
      : plan
        ? [
            { name: tr('Переименовать'), icon: <PenLine />, on: () => panel({ type: 'plan', plan }) },
            {
              name: tr('Удалить список'),
              icon: <Trash2 />,
              warn: true,
              on: () => panel({ type: 'deletePlan', id: p.id }),
            },
          ]
        : []
    return (
      <div
        key={key}
        className={cn('tree-line', active && 'current', over === key && 'tree-over', folder && 'tree-folder')}
        ref={active ? current : null}
        style={{ paddingLeft: folder ? Math.min(depth, 6) * 15 + 2 : 10 }}
        {...dropTarget(p, key)}
      >
        {folder &&
          (has ? (
            <button
              className="tree-fold"
              aria-expanded={open}
              aria-label={(open ? tr('Свернуть') + ' ' : tr('Раскрыть') + ' ') + name}
              onClick={() => toggle(p.id)}
            >
              <ChevronRight />
            </button>
          ) : (
            <span className="tree-fold" />
          ))}
        <button
          className="tree-target"
          aria-current={active ? 'page' : undefined}
          title={name}
          onClick={() => navigate(p)}
          onKeyDown={(e) => {
            if (!folder) return
            if (e.key === 'ArrowRight' && has) {
              e.preventDefault()
              toggle(p.id, true)
            }
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              if (has && open) toggle(p.id, false)
              else if (folder.parent) navigate({ type: 'folder', id: folder.parent })
            }
          }}
        >
          {icon}
          <span>{name}</span>
        </button>
        {!!options.length && (
          <Menu label={tr('Действия ·') + ' ' + name} items={options} className="tree-more" />
        )}
      </div>
    )
  }
  const visible = new Set([0])
  const matches = new Set<number>()
  if (q)
    for (const f of rows) {
      if (alias(f.name).includes(q) || boardsByScope.get(f.id)?.some((b) => alias(b.name).includes(q)))
        for (const parent of chain(lib.folders, f.id)) matches.add(parent.id)
    }
  const lists = lib.plans.filter((p) => alias(p.name).includes(q))
  function group(title: string, expanded: boolean, toggle: () => void, add: string, create: () => void) {
    return (
      <div className="tree-head">
        <button aria-expanded={expanded} onClick={toggle}>
          {title}
          <ChevronRight />
        </button>
        <IconButton label={add} className="size-6" onClick={create}>
          <Plus />
        </IconButton>
      </div>
    )
  }
  return (
    <>
      <div className="drawer-top">
        {filtering ? (
          <div className="drawer-search">
            <Search />
            <Input
              placeholder={tr('Папка или список')}
              aria-label={tr('Поиск по папкам и спискам')}
              ref={input}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setFiltering(false)
                  search('')
                }
              }}
            />
            <IconButton
              label={tr('Очистить фильтр')}
              className="size-6"
              onClick={() => {
                setFiltering(false)
                search('')
              }}
            >
              <X />
            </IconButton>
          </div>
        ) : (
          <>
            <span>{tr('Библиотека')}</span>
            <IconButton
              label={tr('Найти папку или список')}
              className="size-7"
              onClick={() => {
                setFiltering(true)
                requestAnimationFrame(() => input.current?.focus())
              }}
            >
              <Search />
            </IconButton>
          </>
        )}
        {!wide && (
          <Hint label={withShortcut(tr('Скрыть панель'), 'sidebar')}>
            <button className="tree-hide" onClick={close} aria-label={tr('Скрыть панель')}>
              <PanelLeftClose />
            </button>
          </Hint>
        )}
      </div>
      <div className="drawer-scroll">
        {!q && nav(all, <Library />)}
        {boardRows(0, 1)}
        {!q && nav({ type: 'inbox', id: 0 }, <Inbox />)}
        {boardRows(-1, 1)}
        {(!q || !!matches.size) &&
          group(
            tr('Проекты'),
            !!q || projects,
            () => setProjects(!projects),
            tr('Новый проект'),
            () => panel({ type: 'folder', parent: 0 })
          )}
        {(!!q || projects) &&
          rows.map((f) => {
            if (q ? !matches.has(f.id) : !visible.has(f.parent)) return null
            const open = !!q || expanded.has(f.id)
            if (open) visible.add(f.id)
            return (
              <div key={f.id}>
                {nav(
                  { type: 'folder', id: f.id },
                  open && children.has(f.id) ? <FolderOpen /> : <Folder />,
                  f.depth
                )}
                {open && boardRows(f.id, f.depth + 2)}
              </div>
            )
          })}
        {!rows.length && !q && projects && (
          <button className="tree-empty" onClick={() => panel({ type: 'folder', parent: 0 })}>
            {tr('Создать первый проект')}
          </button>
        )}
        {(!q || !!lists.length) &&
          group(
            tr('Списки'),
            !!q || plans,
            () => {
              setPlans(!plans)
              localStorage.setItem('polka.plans', plans ? 'closed' : 'open')
            },
            tr('Новый список'),
            () => panel({ type: 'plan' })
          )}
        {(!!q || plans) && lists.map((pl) => nav({ type: 'plan', id: pl.id }, <ClipboardList />))}
        {q &&
          !matches.size &&
          !lists.length &&
          !(lib.boards ?? []).some((b) => alias(b.name).includes(q)) && (
            <p className="tree-empty">{tr('Ничего не найдено')}</p>
          )}
      </div>
      <div className="drawer-bottom">
        {nav({ type: 'trash', id: 0 }, <Trash2 />)}
        <IconButton label={tr('Настройки')} className="size-8" onClick={() => panel({ type: 'settings' })}>
          <Settings2 />
        </IconButton>
      </div>
    </>
  )
}
