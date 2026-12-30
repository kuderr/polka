import { tr, language } from './i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { explain } from './api'
import { descend, filterItems, type Place, type BoardInfo } from './model'
import { scopeOf, ordered, sortNames, rearrange, type Sort, type ShelfView } from './shelf'
import type { Store } from './useLibrary'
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
  const [sortPref, setSort] = useState<{ key: string; sort: Sort }>()
  const [active, setActive] = useState<{ key: string; id: number }>()
  const [view, setView] = useState<'grid' | 'list'>(() =>
    localStorage.getItem('polka.view') === 'list' ? 'list' : 'grid'
  )
  const [kind, pick] = useState('')
  const [density, setDensity] = useState(() => localStorage.getItem('polka.density') || 'normal')
  const [pending, placeOnBoard] = useState<{ key: string; ids: number[] }>()
  const [optimistic, setOptimistic] = useState<{ key: string; ids: number[] }>()
  const inFlight = useRef(false)
  const boardSelection = active?.key === boardKey ? active.id : Number(localStorage.getItem(boardKey) ?? -1)
  const supported = !!lib.boards && !!lib.identity
  const canBoard = supported && !isTrash && p.type !== 'plan' && !query
  const onBoard = canBoard && boardSelection >= 0
  const mode: ShelfView = onBoard ? 'board' : view
  const boards = useMemo(() => lib.boards?.filter((b) => b.scope === scope) ?? [], [lib.boards, scope])
  const activeBoard = onBoard ? boards.find((b) => b.id === boardSelection)?.id || boards[0]?.id || 0 : 0
  const saved = lib.orders?.find((o) => o.scope === scope)
  const order = optimistic?.key === context ? optimistic.ids : saved?.ids
  const preferred =
    sortPref?.key === sortKey
      ? sortPref.sort
      : (readSort(localStorage.getItem(sortKey)) ??
        (saved ? 'manual' : (readSort(localStorage.getItem('polka.sort')) ?? 'recent')))
  const sort = preferred === 'manual' && (!!query || isTrash) ? 'recent' : preferred
  const folder = lib.folders.find((f) => p.type === 'folder' && f.id === p.id)
  const locale = language()
  const grid = useMemo(() => {
    const ids = folder && !query ? descend(lib.folders, folder.id) : null
    let items = lib.items.filter(
      (i) =>
        !!i.trashed === isTrash &&
        (!kind || i.kind === kind) &&
        (!ids || ids.has(i.folder)) &&
        (query || p.type !== 'inbox' || !i.folder)
    )
    if (query) items = filterItems(items, query, lib.folders)
    return ordered(items, sort, order)
  }, [lib.items, lib.folders, p, query, kind, sort, order, locale])
  const ids = useMemo(() => grid.map((i) => i.id), [grid])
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
  function boardMode(id: number, key = boardKey) {
    localStorage.setItem(key, String(id))
    setActive({ key, id })
  }
  function changeView(next: ShelfView) {
    if (next === 'board') {
      boardMode(activeBoard || Number(localStorage.getItem(boardKey + '.last')) || boards[0]?.id || 0)
      pick('')
      window.scrollTo({ top: 0 })
    } else {
      setView(next)
      if (onBoard) boardMode(-1)
      localStorage.setItem('polka.view', next)
    }
    select(new Set())
  }
  function visitShelf(destination: Place, focus = 0) {
    // The tree gives folders and their boards separate destinations.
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
  function enqueue(targets: number[]) {
    placeOnBoard((prev) => ({
      key: boardKey,
      ids: Array.from(new Set([...(prev?.key === boardKey ? prev.ids : []), ...targets])),
    }))
  }
  function toBoard(targets: number[]) {
    enqueue(targets)
    changeView('board')
  }
  const canArrange = supported && !isTrash && !query && !kind && p.type !== 'plan'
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
    void commit(next, saved?.version ?? 0, 'manual', { ids: saved?.ids ?? ids, sort })
  }
  return {
    grid,
    ids,
    scope,
    sort,
    chooseSort,
    kind,
    pick,
    density,
    changeDensity,
    folder,
    isTrash,
    canArrange,
    arranging: !!optimistic,
    arrange,
    canBoard,
    onBoard,
    boards,
    activeBoard,
    chooseBoard,
    mode,
    changeView,
    visit,
    visitShelf,
    enqueue,
    toBoard,
    queued: pending?.key === boardKey ? pending.ids : undefined,
    consume: () => placeOnBoard(undefined),
    supported,
  }
}
export type Shelf = ReturnType<typeof useShelf>
