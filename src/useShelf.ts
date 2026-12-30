import { tr, language } from './i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { explain } from './api'
import { filterItems, type Place, type BoardInfo } from './model'
import { scopeOf, ordered, sortNames, rearrange, range, type Sort, type ShelfView } from './shelf'
import {
  canOrderFolder,
  directFolderOrder,
  folderContents,
  folderModeKey,
  folderView,
  readFolderMode,
  type FolderMode,
} from './folderView'
import type { Store, DropPoint } from './useLibrary'
import { saveOrder } from './shelfOrder'

const readSort = (v: string | null): Sort | undefined =>
  v && Object.hasOwn(sortNames, v) ? (v as Sort) : undefined
export function useShelf(s: Store) {
  const { lib, place: p, query, select } = s
  const scope = scopeOf(p)
  const isTrash = p.type === 'trash'
  const context = (lib.identity || '') + '.' + (isTrash ? 'trash' : scope)
  const sortKey = 'polka.sort.' + context
  const boardKey = 'polka.board.' + context
  // A trash tab belongs to this visit. Searching keeps the current tab.
  // An old server with no board trash must never offer the new operations.
  const [trashView, setTrashView] = useState<{ place: Place; generation?: string; boards: boolean }>()
  const generation = lib.generation ?? lib.identity
  const hasDeletedBoards = isTrash && !!lib.trashedBoards?.length
  const trashCount = useMemo(
    () => (isTrash ? lib.items.reduce((n, item) => n + (item.trashed ? 1 : 0), 0) : 0),
    [isTrash, lib.items]
  )
  const boardTrash =
    hasDeletedBoards &&
    (trashCount === 0 || (trashView?.place === p && trashView.generation === generation && trashView.boards))
  function showBoardTrash(boards: boolean) {
    if (boards === boardTrash || !hasDeletedBoards) return
    setTrashView({ place: p, generation, boards })
    select(new Set())
    s.target(0)
    pick('')
    window.scrollTo({ top: 0 })
  }
  const [sortPref, setSort] = useState<{ key: string; sort: Sort }>()
  const [folderPref, setFolderPref] = useState<{ key: string; mode: FolderMode }>()
  const [active, setActive] = useState<{ key: string; id: number }>()
  const [view, setView] = useState<Exclude<ShelfView, 'board'>>(() => {
    const saved = localStorage.getItem('polka.view')
    return saved === 'list' || saved === 'gallery' ? saved : 'grid'
  })
  const [kind, pick] = useState('')
  const [density, setDensity] = useState(() => localStorage.getItem('polka.density') || 'normal')
  const [pending, placeOnBoard] = useState<{ target: { key: string }; ids: number[]; point?: DropPoint }[]>(
    []
  )
  const [optimistic, setOptimistic] = useState<{ key: string; ids: number[] }>()
  const inFlight = useRef(false)
  const boardSelection = active?.key === boardKey ? active.id : Number(localStorage.getItem(boardKey) ?? -1)
  const supported = !!lib.boards && !!lib.identity
  const canBoard = supported && !isTrash && p.type !== 'plan' && !query
  const onBoard = canBoard && boardSelection >= 0
  const mode: ShelfView = onBoard ? 'board' : view
  const boards = useMemo(() => lib.boards?.filter((b) => b.scope === scope) ?? [], [lib.boards, scope])
  const activeBoard = onBoard ? boards.find((b) => b.id === boardSelection)?.id || boards[0]?.id || 0 : 0
  const lastBoard = () =>
    activeBoard || Number(localStorage.getItem(boardKey + '.last')) || boards[0]?.id || 0
  // File uploads can finish after the user has switched to another board in
  // the same folder. Bind each batch (and its cursor position) to its target.
  const insertionKey = (id: number) => [lib.generation ?? lib.identity, scope, id].join(':')
  const boardTarget = insertionKey(activeBoard)
  const target = useMemo(() => ({ key: boardTarget }), [boardTarget])
  const batch = pending.find((b) => b.target.key === boardTarget)
  function savedBoard(id: number) {
    // An upload that started on a blank board still refers to this object.
    // Bind it to the board's first durable ID, including pending batches.
    if (!activeBoard) target.key = insertionKey(id)
    chooseBoard(id)
  }
  const saved = lib.orders?.find((o) => o.scope === scope)
  const order = optimistic?.key === context ? optimistic.ids : saved?.ids
  const preferred =
    sortPref?.key === sortKey
      ? sortPref.sort
      : (readSort(localStorage.getItem(sortKey)) ??
        (saved ? 'manual' : (readSort(localStorage.getItem('polka.sort')) ?? 'recent')))
  const sort = preferred === 'manual' && (!!query || isTrash) ? 'recent' : preferred
  const folder = lib.folders.find((f) => p.type === 'folder' && f.id === p.id)
  const contents = useMemo(
    () => (folder ? folderContents(lib.folders, lib.items, folder.id) : undefined),
    [lib.folders, lib.items, folder]
  )
  const folderKey = folderModeKey(lib.identity, folder?.id ?? 0)
  const folderMode =
    folderPref?.key === context
      ? folderPref.mode
      : readFolderMode(folderKey ? localStorage.getItem(folderKey) : null)
  const { childFolders, canGroupFolders, showFolders, source } = folderView(
    contents,
    folderMode,
    query,
    onBoard
  )
  const locale = language()
  const grid = useMemo(() => {
    if (boardTrash) return []
    let items = (source ?? lib.items).filter(
      (i) =>
        !!i.trashed === isTrash &&
        (onBoard || !kind || i.kind === kind) &&
        (query || p.type !== 'inbox' || !i.folder)
    )
    if (query) items = filterItems(items, query, lib.folders)
    return ordered(items, sort, order)
  }, [source, lib.items, lib.folders, p, query, kind, onBoard, sort, order, locale, boardTrash])
  const ids = useMemo(() => grid.map((i) => i.id), [grid])
  const anchor = useRef(0)
  useEffect(() => {
    anchor.current = 0
  }, [p, query, kind, onBoard, showFolders, lib.generation])
  function mark(id: number, multi = false, shift = false) {
    if (shift) {
      if (!anchor.current || !ids.includes(anchor.current))
        anchor.current = s.selected.values().next().value || ids[0]
      select(range(ids, anchor.current, id, multi ? s.selected : []))
    } else {
      anchor.current = id
      const next = new Set(s.selected)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      select(next)
    }
  }
  function focusCard(id: number, extendFrom = 0, multi = false) {
    if (extendFrom) {
      if (!s.selected.size || !anchor.current) anchor.current = extendFrom
      mark(id, multi, true)
    } else anchor.current = id
    // Let the virtual window materialize the row before focusing its button.
    s.target(id)
  }
  useEffect(() => {
    // Selection belongs to visible cards, including those outside the virtual window.
    select((prev) => {
      if (!prev.size) return prev
      const valid = new Set(ids.filter((id) => prev.has(id)))
      return valid.size === prev.size ? prev : valid
    })
  }, [ids, select])
  useEffect(() => {
    pick('')
  }, [p])
  function chooseSort(v: Sort) {
    setSort({ key: sortKey, sort: v })
    localStorage.setItem(sortKey, v)
  }
  function changeDensity(v: string) {
    localStorage.setItem('polka.density', v)
    setDensity(v)
  }
  function changeFolderMode(next: FolderMode) {
    if (!canGroupFolders || next === folderMode) return
    setFolderPref({ key: context, mode: next })
    if (folderKey) localStorage.setItem(folderKey, next)
    select(new Set())
    s.target(0)
    window.scrollTo({ top: 0 })
  }
  function boardMode(id: number, key = boardKey) {
    localStorage.setItem(key, String(id))
    setActive({ key, id })
  }
  function changeView(next: ShelfView) {
    if (next === 'board') {
      boardMode(lastBoard())
      pick('')
      window.scrollTo({ top: 0 })
    } else {
      setView(next)
      if (onBoard) boardMode(-1)
      localStorage.setItem('polka.view', next)
    }
    // Grid, list and gallery are presentations of the same selection.
    if (next === 'board' || onBoard) select(new Set())
  }
  function visitShelf(destination: Place, focus = 0) {
    // The tree gives folders and their boards separate destinations.
    if (focus) pick('')
    if (destination.type !== 'plan' && destination.type !== 'trash') {
      boardMode(-1, 'polka.board.' + lib.identity + '.' + scopeOf(destination))
    }
    s.go(destination, focus)
  }
  function visit(b: BoardInfo, focus = 0) {
    const key = 'polka.board.' + lib.identity + '.' + b.scope
    boardMode(b.id, key)
    localStorage.setItem(key + '.last', String(b.id))
    s.go(
      b.scope === -1
        ? { type: 'inbox', id: 0 }
        : b.scope
          ? { type: 'folder', id: b.scope }
          : { type: 'all', id: 0 },
      focus
    )
  }
  function chooseBoard(id: number) {
    boardMode(id)
    localStorage.setItem(boardKey + '.last', String(id))
  }
  function enqueue(targets: number[], point?: DropPoint, board = activeBoard) {
    const destination = board === activeBoard ? target : { key: insertionKey(board) }
    placeOnBoard((prev) => [...prev, { target: destination, ids: Array.from(new Set(targets)), point }])
  }
  function toBoard(targets: number[]) {
    const remembered = lastBoard()
    enqueue(targets, undefined, boards.some((b) => b.id === remembered) ? remembered : (boards[0]?.id ?? 0))
    changeView('board')
  }
  const fits = useMemo(
    () => !contents || canOrderFolder(contents.cards, showFolders ? saved?.ids : undefined),
    [contents, showFolders, saved?.ids]
  )
  const canArrange = supported && !isTrash && !query && !kind && p.type !== 'plan' && fits
  async function commit(
    values: number[],
    version: number,
    display: Sort,
    undo?: { ids: number[]; sort: Sort }
  ) {
    if (inFlight.current || !lib.identity) return
    inFlight.current = true
    const oldSort = sort
    setOptimistic({ key: context, ids: values })
    chooseSort(display)
    try {
      const changed = await saveOrder(s.api, lib.generation ?? lib.identity, { scope, ids: values, version })
      await s.refresh()
      if (undo)
        toast.success(tr('Порядок сохранён'), {
          id: 'order-' + context,
          action: { label: tr('Отменить'), onClick: () => void commit(undo.ids, changed.version, undo.sort) },
        })
    } catch (error) {
      chooseSort(oldSort)
      await s.refresh()
      toast.error(explain(error))
    } finally {
      inFlight.current = false
      setOptimistic(undefined)
    }
  }
  function arrange(moving: number[], target: number, after: boolean) {
    if (!canArrange || inFlight.current) return
    const next = rearrange(ids, moving, target, after)
    if (next === ids) return
    if (showFolders && contents) {
      const merged = directFolderOrder(contents.cards, lib.items, next, sort, saved?.ids)
      if (merged) void commit(merged.ids, saved?.version ?? 0, 'manual', { ids: merged.undo, sort })
      return
    }
    void commit(next, saved?.version ?? 0, 'manual', { ids: saved?.ids ?? ids, sort })
  }
  return {
    grid,
    ids,
    mark,
    focusCard,
    scope,
    sort,
    chooseSort,
    kind,
    pick,
    density,
    changeDensity,
    folder,
    folderMode,
    changeFolderMode,
    childFolders,
    canGroupFolders,
    showFolders,
    isTrash,
    boardTrash,
    showBoardTrash,
    trashCount,
    canArrange,
    arranging: !!optimistic,
    arrange,
    canBoard,
    onBoard,
    boards,
    activeBoard,
    chooseBoard,
    savedBoard,
    mode,
    changeView,
    visit,
    visitShelf,
    enqueue,
    toBoard,
    queued: onBoard ? batch?.ids : undefined,
    queuedPoint: batch?.point,
    consume: () => placeOnBoard((prev) => prev.filter((b) => b !== batch)),
    supported,
  }
}
export type Shelf = ReturnType<typeof useShelf>
