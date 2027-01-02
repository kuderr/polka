import { referenceAction } from './reference/actions'
import { tr } from './i18n.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  ChevronRight,
  ClipboardList,
  Copy,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Library,
  ListFilter,
  PanelLeftClose,
  PenLine,
  Plus,
  Presentation,
  Search,
  SquarePlus,
  Trash2,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from './lib/utils'
import { Hint, IconButton, Menu, type Show, type Panel, type Action, type Actions } from './ui'
import { keepActiveFocus } from './MenuItems'
import { ContextActions } from './ContextActions'
import { shortcutLabel, withShortcut } from './shortcuts.ts'
import { copyPlace } from './copyPlace'
import {
  chain,
  descend,
  alias,
  label,
  tree,
  dropped,
  all,
  type Place,
  type BoardInfo,
  type Destination,
} from './model'
import { acceptsMaterials, beginDrag, dragKind, dragIds, treeSource } from './drag'
import { toast } from 'sonner'
import { explain } from './api'
import { boardTarget, moveBoardAction, moveInTree, treeDestination, type TreeSource } from './TreeMove'
import type { Store } from './useLibrary'
import type { Draft } from './collect'
import { ResumeRow, type Resume } from './resume'
import { boardLocation, type Location } from './tabs/places'
import type { PlaceTabs } from './tabs/usePlaceTabs'
import { SettingsIcon } from './Updates'
import { trashBoardAction } from './TrashBoard'
import { collectionActions, newCollectionAction } from './Collections'
import { collectionPlace, type Collection } from './collectionRules'
import type { Collections } from './useCollections'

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
  resume: Resume
  collections: Collections
  openTab?: PlaceTabs['open']
  s: Store
  show: Show
  wide: boolean
  open: boolean
  close: () => void
  paste: (files: Draft[], d: Destination) => void
  visit: (b: BoardInfo) => void
  activeBoard: number
  showingResults: boolean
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
  useLayoutEffect(() => {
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
        <DialogContent
          id="library-sidebar"
          className="drawer mobile-drawer"
          showCloseButton={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            document.querySelector<HTMLElement>('.mobile-drawer .tree-hide')?.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            keepActiveFocus(event)
            if (event.defaultPrevented || document.querySelector('[role=dialog][data-state=open]')) return
            event.preventDefault()
            document.querySelector<HTMLElement>('.drawer-toggle')?.focus({ preventScroll: true })
          }}
        >
          <DialogTitle className="sr-only">{tr('Библиотека')}</DialogTitle>
          <DialogDescription className="sr-only">{tr('Проекты, доски и списки')}</DialogDescription>
          <SidebarBody {...props} />
        </DialogContent>
      </Dialog>
    )
  return (
    <aside
      id="library-sidebar"
      className="drawer desktop-drawer"
      aria-label={tr('Библиотека')}
      inert={!open}
      aria-hidden={!open}
    >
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
function SidebarBody({
  s,
  show,
  wide,
  close,
  open,
  paste,
  visit,
  visitShelf,
  activeBoard,
  showingResults,
  stopDrag,
  resume,
  collections,
  openTab,
}: Props) {
  const { lib, place } = s
  const key = 'polka.expanded.' + lib.identity
  const [expanded, setExpanded] = useState(() => readExpanded(key))
  const [plans, setPlans] = useState(
    localStorage.getItem('polka.plans') !== 'closed' || place.type === 'plan'
  )
  const [projects, setProjects] = useState(true)
  const [savedOpen, setSavedOpen] = useState(true)
  const [filtering, setFiltering] = useState(false)
  const [query, search] = useState('')
  const [over, setOver] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const returnToFilter = useRef(false)
  const current = useRef<HTMLDivElement>(null)
  const firstCollection = useRef<HTMLButtonElement>(null)
  const q = alias(query.trim())
  const rows = useMemo(() => tree(lib.folders), [lib.folders])
  const folderById = useMemo(() => new Map(lib.folders.map((f) => [f.id, f])), [lib.folders])
  const planById = useMemo(() => new Map(lib.plans.map((p) => [p.id, p])), [lib.plans])
  // A folder includes its descendants. Compute availability once, never a
  // separate shelf sort or a scan of all materials for each visible row.
  const available = useMemo(() => {
    const folders = new Set<number>()
    if (!open) return { folders, lists: new Set<number>() }
    const items = new Set<number>()
    for (const item of lib.items) {
      if (item.trashed) continue
      folders.add(item.folder)
      if (lib.steps.length) items.add(item.id)
    }
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      if (row.parent && folders.has(row.id)) folders.add(row.parent)
    }
    const lists = new Set(lib.steps.filter((step) => items.has(step.item)).map((step) => step.plan))
    return { folders, lists }
  }, [lib.items, lib.steps, rows, open])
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
    if (place.type === 'collection') setSavedOpen(true)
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
    if (over === 'projects' && !projects) {
      const t = setTimeout(() => setProjects(true), 540)
      return () => clearTimeout(t)
    }
    if (!over.startsWith('folder')) return
    const id = Number(over.slice(6))
    if (!children.has(id) || expanded.has(id)) return
    const t = setTimeout(() => setExpanded((prev) => new Set([...prev, id])), 540)
    return () => clearTimeout(t)
  }, [over, projects])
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
  // On mobile the drawer traps focus. Return it before the trap redirects
  // it to another control. Navigating away must leave the new view in charge.
  useLayoutEffect(() => {
    if (filtering || !returnToFilter.current) return
    returnToFilter.current = false
    top.current?.querySelector<HTMLButtonElement>('.tree-find')?.focus()
  }, [filtering])
  function filter(on: boolean) {
    returnToFilter.current = !on
    setFiltering(on)
    if (!on) search('')
  }
  const newProject = {
    name: tr('Новый проект'),
    icon: <FolderPlus />,
    on: () => panel({ type: 'folder', parent: 0 }),
  }
  const newList = { name: tr('Новый список'), icon: <ClipboardList />, on: () => panel({ type: 'plan' }) }
  const newCollection = newCollectionAction(collections.generation!, (p) =>
    panel({
      ...p,
      focusOrigin: wide
        ? (firstCollection.current ?? p.focusOrigin)
        : document.querySelector('.drawer-toggle'),
    })
  )
  const hide = {
    name: tr('Скрыть панель'),
    icon: <PanelLeftClose />,
    shortcut: shortcutLabel('sidebar'),
    on: close,
  }
  const treeActions: Actions = [
    newProject,
    newList,
    collections.supported && newCollection,
    'line',
    filtering
      ? { name: tr('Очистить фильтр'), icon: <X />, on: () => filter(false) }
      : { name: tr('Найти папку или список'), icon: <Search />, on: () => filter(true) },
    hide,
  ]
  function dragRow(e: DragEvent, source: TreeSource) {
    e.dataTransfer.effectAllowed = 'move'
    const row = e.currentTarget
    const id = source.type === 'moveBoard' ? source.board.id : source.folder.id
    const signal = beginDrag(e, 'tree', [id], source)
    row.classList.add('tree-dragging')
    signal.addEventListener(
      'abort',
      () => {
        row.classList.remove('tree-dragging')
        setOver('')
      },
      { once: true }
    )
  }
  async function moveRow(source: TreeSource, scope: number) {
    try {
      await moveInTree(s, source, scope, activeBoard, visit)
      if (scope > 0) toggle(scope, true)
      if (scope > 0 || source.type === 'moveFolder') setProjects(true)
    } catch (e) {
      toast.error(explain(e))
      await s.refresh()
    }
  }
  function dropTarget(p: Place, key: string) {
    if (p.type === 'trash') return {}
    return {
      onDragOver: (e: DragEvent) => {
        const source = treeSource(e.dataTransfer)
        if (source) {
          if (treeDestination(source, p) === undefined) {
            setOver('')
            return
          }
        } else if (p.type === 'all' || !acceptsMaterials(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        stopDrag()
        e.dataTransfer.dropEffect =
          source || (p.type !== 'plan' && dragKind(e.dataTransfer) === 'items') ? 'move' : 'copy'
        setOver(key)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver('')
      },
      onDrop: (e: DragEvent) => {
        const source = treeSource(e.dataTransfer)
        if (!source && p.type === 'all') return
        e.preventDefault()
        e.stopPropagation()
        setOver('')
        stopDrag()
        if (source) {
          const scope = treeDestination(source, p)
          if (scope !== undefined) void moveRow(source, scope)
          return
        }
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
  function tabAction(to: Location) {
    return (
      !!openTab && {
        name: tr('Открыть в новой вкладке'),
        icon: <SquarePlus />,
        on: () => {
          done()
          openTab(to)
        },
      }
    )
  }
  function target(to: Location, navigate: () => void) {
    return {
      onClick: (e: React.MouseEvent) => {
        if (openTab && (e.metaKey || e.ctrlKey)) openTab(to, 'background')
        else navigate()
      },
      onMouseDown: (e: React.MouseEvent) => {
        if (openTab && e.button === 1) e.preventDefault()
      },
      onAuxClick: (e: React.MouseEvent) => {
        if (openTab && e.button === 1) openTab(to, 'background')
      },
    }
  }
  function boardRows(scope: number, depth: number) {
    return boardsByScope
      .get(scope)
      ?.filter((b) => alias(b.name).includes(q))
      .map((b) => {
        const open = () => {
          done()
          visit(b)
        }
        const shelf: Place =
          scope === -1 ? { type: 'inbox', id: 0 } : scope ? { type: 'folder', id: scope } : all
        const options: Actions = [
          { name: tr('Открыть'), icon: <Presentation />, on: open },
          tabAction(boardLocation(b)),
          { name: tr('Открыть полку'), icon: <Library />, on: () => navigate(shelf) },
          referenceAction(s, 'board', b.id),
          moveBoardAction(s, b, activeBoard === b.id, panel),
          'line',
          trashBoardAction(s, b, activeBoard === b.id, panel),
        ]
        return (
          <ContextActions key={'board' + b.id} items={options}>
            <div
              className={cn('tree-line tree-board', activeBoard === b.id && 'current')}
              ref={activeBoard === b.id ? current : null}
              style={{ paddingLeft: Math.min(depth, 6) * 15 + 10 }}
            >
              <button
                className="tree-target"
                title={b.name}
                draggable={!!lib.treeMoves}
                onDragStart={(e) =>
                  dragRow(e, { type: 'moveBoard', ...boardTarget(s, b, activeBoard === b.id) })
                }
                {...target(boardLocation(b), open)}
                aria-current={activeBoard === b.id ? 'page' : undefined}
              >
                <Presentation />
                <span>{b.name}</span>
              </button>
              <Menu label={tr('Действия ·') + ' ' + b.name} items={options} className="tree-more" />
            </div>
          </ContextActions>
        )
      })
  }
  function nav(p: Place, icon: ReactNode, depth = 0, rule?: Collection) {
    const folder = p.type === 'folder' ? folderById.get(p.id) : undefined
    const list = p.type === 'plan' ? planById.get(p.id) : undefined
    const plan = list?.id !== 1 ? list : undefined
    const name = rule?.name ?? folder?.name ?? list?.name ?? label(lib, p)
    const key = p.type + p.id
    const has = !!folder && children.has(p.id)
    const open = expanded.has(p.id) || !!q
    const active = p.type === place.type && p.id === place.id && !showingResults && !activeBoard
    const canCopy =
      p.type === 'plan'
        ? available.lists.has(p.id)
        : p.type === 'all'
          ? available.folders.size > 0
          : p.type !== 'trash' && available.folders.has(p.id)
    const copy = canCopy && {
      name: tr('Скопировать как Markdown'),
      icon: <Copy />,
      on: () => void copyPlace(lib, p),
    }
    const options: Actions = folder
      ? [
          tabAction(p),
          {
            name: tr('Создать подпапку'),
            icon: <FolderPlus />,
            on: () => panel({ type: 'folder', parent: folder.id }),
          },
          {
            name: tr('Переименовать или перенести'),
            icon: <PenLine />,
            on: (focusOrigin) => panel({ type: 'folder', parent: folder.parent, folder, focusOrigin }),
          },
          copy,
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
            copy,
            'line',
            {
              name: tr('Удалить список'),
              icon: <Trash2 />,
              warn: true,
              on: () => panel({ type: 'deletePlan', id: p.id }),
            },
          ]
        : rule
          ? [tabAction(p), ...collectionActions(rule, collections.generation!, panel)]
          : [(p.type === 'all' || p.type === 'inbox') && tabAction(p), copy]
    const context: Actions = [
      { name: tr('Открыть'), icon, on: () => navigate(p) },
      has &&
        !q && {
          name: open ? tr('Свернуть') : tr('Раскрыть'),
          icon: <ChevronRight className={open ? 'rotate-90' : undefined} />,
          on: () => toggle(p.id, !open),
        },
      ...options,
    ]
    return (
      <ContextActions key={key} items={context}>
        <div
          className={cn(
            'tree-line',
            active && 'current',
            over === key && 'tree-over',
            folder && 'tree-folder'
          )}
          ref={active ? current : null}
          style={{ paddingLeft: folder ? Math.min(depth, 6) * 15 + 2 : 10 }}
          {...(rule ? {} : dropTarget(p, key))}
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
            draggable={!!folder && !!lib.treeMoves}
            onDragStart={
              folder
                ? (e) =>
                    dragRow(e, {
                      type: 'moveFolder',
                      folder,
                      generation: lib.generation ?? lib.identity,
                      descendants: descend(lib.folders, folder.id),
                    })
                : undefined
            }
            aria-current={active ? 'page' : undefined}
            title={name}
            {...(list || p.type === 'trash' ? { onClick: () => navigate(p) } : target(p, () => navigate(p)))}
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
          {!!(folder || plan || rule) && (
            <Menu label={tr('Действия ·') + ' ' + name} items={options} className="tree-more" />
          )}
        </div>
      </ContextActions>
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
  const saved = collections.rules.filter((rule) => alias(rule.name).includes(q))
  const collectionSearch = collections.rules.length ? tr('Найти папку, список или подборку') : ''
  function group(title: string, expanded: boolean, toggle: () => void, create: Action) {
    return (
      <ContextActions
        items={[
          create,
          !q && {
            name: expanded ? tr('Свернуть') : tr('Раскрыть'),
            icon: <ChevronRight className={expanded ? 'rotate-90' : undefined} />,
            on: toggle,
          },
        ]}
      >
        <div
          className={cn('tree-head', create === newProject && over === 'projects' && 'tree-over')}
          {...(create === newProject ? dropTarget(all, 'projects') : {})}
        >
          <button aria-expanded={expanded} onClick={toggle}>
            {title}
            <ChevronRight />
          </button>
          <IconButton label={create.name} className="size-6" onClick={create.on}>
            <Plus />
          </IconButton>
        </div>
      </ContextActions>
    )
  }
  return (
    <>
      <ContextActions items={treeActions}>
        <div ref={top} className="drawer-top">
          {filtering ? (
            <div className="drawer-search">
              <Search />
              <Input
                placeholder={collectionSearch ? tr('Найти…') : tr('Папка или список')}
                aria-label={collectionSearch || tr('Поиск по папкам и спискам')}
                autoFocus
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    filter(false)
                  }
                }}
              />
              <IconButton label={tr('Очистить фильтр')} className="size-6" onClick={() => filter(false)}>
                <X />
              </IconButton>
            </div>
          ) : (
            <>
              <span className="drawer-heading">
                <Library aria-hidden="true" />
                {tr('Библиотека')}
              </span>
              <IconButton
                label={collectionSearch || tr('Найти папку или список')}
                className="tree-find size-7"
                onClick={() => filter(true)}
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
      </ContextActions>
      <ContextActions
        items={(e) =>
          e.target === e.currentTarget || (e.target instanceof Element && e.target.closest('.tree-empty'))
            ? treeActions
            : null
        }
      >
        <nav className="drawer-scroll" aria-label={tr('Проекты, доски и списки')}>
          {!filtering && (
            <ResumeRow
              resume={resume}
              done={done}
              onClear={() => top.current?.querySelector<HTMLButtonElement>('.tree-find')?.focus()}
            />
          )}
          {!q && nav(all, <Library />)}
          {boardRows(0, 1)}
          {!q && nav({ type: 'inbox', id: 0 }, <Inbox />)}
          {boardRows(-1, 1)}
          {(!q || !!matches.size) &&
            group(tr('Проекты'), !!q || projects, () => setProjects(!projects), newProject)}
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
            <button className="tree-empty" onClick={newProject.on}>
              {tr('Создать первый проект')}
            </button>
          )}
          {collections.supported && !q && !saved.length && (
            <ContextActions items={[newCollection]}>
              <div className="tree-head">
                <Hint label={newCollection.name}>
                  <button
                    ref={firstCollection}
                    className="justify-between"
                    aria-haspopup="dialog"
                    onClick={(event) => newCollection.on(event.currentTarget)}
                  >
                    {tr('Подборки')}
                    <span className="grid size-6 shrink-0 place-items-center">
                      <Plus aria-hidden />
                    </span>
                  </button>
                </Hint>
              </div>
            </ContextActions>
          )}
          {!!saved.length &&
            group(tr('Подборки'), !!q || savedOpen, () => setSavedOpen(!savedOpen), newCollection)}
          {(!!q || savedOpen) &&
            saved.map((rule) =>
              nav(collectionPlace(collections.generation!, rule.id), <ListFilter />, 0, rule)
            )}
          {(!q || !!lists.length) &&
            group(
              tr('Списки'),
              !!q || plans,
              () => {
                setPlans(!plans)
                localStorage.setItem('polka.plans', plans ? 'closed' : 'open')
              },
              newList
            )}
          {(!!q || plans) && lists.map((pl) => nav({ type: 'plan', id: pl.id }, <ClipboardList />))}
          {q &&
            !matches.size &&
            !lists.length &&
            !saved.length &&
            !(lib.boards ?? []).some((b) => alias(b.name).includes(q)) && (
              <p className="tree-empty">{tr('Ничего не найдено')}</p>
            )}
        </nav>
      </ContextActions>
      <ContextActions
        items={(e) =>
          e.target instanceof Element && e.target.closest('.tree-line')
            ? null
            : [
                {
                  name: tr('Настройки'),
                  shortcut: shortcutLabel('settings'),
                  icon: <SettingsIcon />,
                  on: () => panel({ type: 'settings' }),
                },
                hide,
              ]
        }
      >
        <div className="drawer-bottom">
          {nav({ type: 'trash', id: 0 }, <Trash2 />)}
          <IconButton label={tr('Настройки')} className="size-8" onClick={() => panel({ type: 'settings' })}>
            <SettingsIcon />
          </IconButton>
        </div>
      </ContextActions>
    </>
  )
}
