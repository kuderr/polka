import { shelfSearch } from './shelfSearch'
import { useBodyQuery } from './useBodyQuery'
import { imageMatches } from './imageText/regions'
import { useCollections } from './useCollections'
import { tr, language } from './i18n.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { explain } from './api'
import { type Place, type BoardInfo } from './model'
import type { BoardTrail, LinkCanvas } from './board/linkTypes'
import { captureScroll, type ShelfPosition } from './tabs/position'
import { countTags, filteringTags, matchTags, noTagFilter, tagIndex, type TagFilter } from './tags'
import { scopeOf, ordered, sortNames, rearrange, range, type Sort, type ShelfView } from './shelf'
import {
  canOrderFolder,
  directFolderOrder,
  folderContents,
  folderModeKey,
  folderView,
  readFolderMode,
  type FolderMode,
  type SearchScope,
} from './folderView'
import type { Store, DropPoint } from './useLibrary'
import type { Show } from './ui'
import { saveOrder } from './shelfOrder'

const readSort = (v: string | null): Sort | undefined =>
  v && Object.hasOwn(sortNames, v) ? (v as Sort) : undefined
export type TrashTab = 'materials' | 'boards' | 'groups'
type SearchPreference = Exclude<SearchScope, 'trash'>
export function useShelf(s: Store, show: Show) {
  const boardTrail = useRef<BoardTrail | undefined>(undefined)
  const boardCanvas = useRef<LinkCanvas | null>(null)
  const [arrival, resume] = useState<{ place: Place; generation?: string; state: ShelfPosition }>()
  const { lib, place: p, query, select } = s
  const collections = useCollections(s)
  const inCollection = p.type === 'collection'
  const sourceFolder = collections.active?.folder
  const scope = sourceFolder === undefined ? scopeOf(p) : sourceFolder === -1 ? 0 : sourceFolder || -1
  const isTrash = p.type === 'trash'
  const context =
    (lib.identity || '') + '.' + (isTrash ? 'trash' : inCollection ? 'collection.' + p.id : scope)
  const sortKey = 'polka.sort.' + context
  const boardKey = 'polka.board.' + context
  // A trash tab belongs to this visit. Searching keeps the current tab.
  // An old server with no board trash must never offer the new operations.
  const [trashView, setTrashView] = useState<{ place: Place; generation?: string; tab: TrashTab }>()
  const generation = lib.generation ?? lib.identity
  // Restoring the last row can unmount both the row and its section.
  // Resolve the target in the surviving shelf, after React commits the refresh.
  const [trashFocus, setTrashFocus] = useState<{ place: Place; generation?: string; restore: () => void }>()
  function restoreTrashFocus(restore: () => void) {
    setTrashFocus({ place: p, generation, restore })
  }
  useLayoutEffect(() => {
    if (!trashFocus) return
    setTrashFocus(undefined)
    if (
      trashFocus.place === p &&
      trashFocus.generation === generation &&
      document.activeElement === document.body
    )
      trashFocus.restore()
  }, [trashFocus, p, generation])
  const hasDeletedBoards = isTrash && !!lib.trashedBoards?.length
  const trashCount = useMemo(
    () => (isTrash ? lib.items.reduce((n, item) => n + (item.trashed ? 1 : 0), 0) : 0),
    [isTrash, lib.items]
  )
  const groups = isTrash ? lib.entityTrash : undefined
  const groupCount = groups ? groups.folders.length + groups.studyLists.length : 0
  const preferred = trashView?.place === p && trashView.generation === generation ? trashView.tab : undefined
  const trashTab: TrashTab =
    preferred === 'groups' && groupCount
      ? 'groups'
      : preferred === 'boards' && hasDeletedBoards
        ? 'boards'
        : trashCount
          ? 'materials'
          : hasDeletedBoards
            ? 'boards'
            : groupCount
              ? 'groups'
              : 'materials'
  const nonCardTrash = trashTab !== 'materials'
  const bodyQuery = useBodyQuery(s.api, lib, nonCardTrash ? '' : query)
  function showTrashTab(tab: TrashTab) {
    if (tab === trashTab || !isTrash) return
    setTrashView({ place: p, generation, tab })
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
  const [tagSelection, setTags] = useState<{
    place: Place
    generation?: string
    filter: TagFilter
  }>()
  const filteredSelection = useRef<{ all: Set<number>; visible: Set<number> }>(undefined)
  const tagFilter = useMemo(() => {
    if (!tagSelection || tagSelection.place !== p || tagSelection.generation !== generation)
      return noTagFilter
    const { filter } = tagSelection
    const ids = filter.ids.filter((id) => tagIndex(lib.tags).byId.has(id))
    return ids.length === filter.ids.length ? filter : { ...filter, ids }
  }, [tagSelection, p, generation, lib.tags])
  const hasTagFilter = filteringTags(tagFilter)
  const [density, setDensity] = useState(() => localStorage.getItem('polka.density') || 'normal')
  const [pending, placeOnBoard] = useState<{ target: { key: string }; ids: number[]; point?: DropPoint }[]>(
    []
  )
  const [optimistic, setOptimistic] = useState<{ key: string; ids: number[] }>()
  const inFlight = useRef(false)
  const boardSelection = active?.key === boardKey ? active.id : Number(localStorage.getItem(boardKey) ?? -1)
  const supported = !!lib.boards && !!lib.identity
  // An explicit choice also applies to an existing shelf filter when the
  // text field is empty. Keep the choice local to this search and library.
  const [override, setOverride] = useState<{ place: Place; generation?: string; scope: SearchPreference }>()
  const searchPreference =
    override?.place === p && override.generation === generation ? override.scope : undefined
  const searching = !!query || !!searchPreference
  const boardPlace = supported && !inCollection && !isTrash && p.type !== 'plan'
  const canBoard = boardPlace && !searching
  const placementPicker = searching || inCollection
  const canPlaceOnBoard = canBoard || (supported && !!lib.boardPlacement && !isTrash && placementPicker)
  const trail = boardTrail.current
  const expired = !!trail && trail.generation !== generation
  const onBoard = canBoard && boardSelection >= 0 && !expired
  const mode: ShelfView = onBoard ? 'board' : view
  const boards = useMemo(() => lib.boards?.filter((b) => b.scope === scope) ?? [], [lib.boards, scope])
  useEffect(() => {
    if (expired) {
      // The destination ID may now belong to an unrelated board. Leave the
      // linked visit, preserving the user's ordinary shelf view and cameras.
      const key = active?.key ?? boardKey
      for (const pref of [key, key + '.last']) {
        if (localStorage.getItem(pref) === String(trail.target)) localStorage.removeItem(pref)
      }
      setActive({ key: boardKey, id: -1 })
    }
    if ((!onBoard && !searching) || boardTrail.current?.generation !== generation)
      boardTrail.current = undefined
  }, [onBoard, generation, expired, searching])
  // A library search temporarily replaces the canvas. Its tab is still
  // distinct from another tab showing the board's parent shelf.
  const tabBoard =
    boardPlace && boardSelection >= 0 && !expired
      ? boards.find((b) => b.id === boardSelection)?.id ||
        (trail?.target === boardSelection && trail.generation === generation
          ? boardSelection
          : boards[0]?.id || 0)
      : undefined
  const activeBoard = onBoard ? tabBoard! : 0
  function lastBoard() {
    const remembered = activeBoard || Number(localStorage.getItem(boardKey + '.last'))
    return boards.some((b) => b.id === remembered) ? remembered : (boards[0]?.id ?? 0)
  }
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
  const preferredSort =
    sortPref?.key === sortKey
      ? sortPref.sort
      : (readSort(localStorage.getItem(sortKey)) ??
        (inCollection
          ? 'recent'
          : saved
            ? 'manual'
            : (readSort(localStorage.getItem('polka.sort')) ?? 'recent')))
  const sort = preferredSort === 'manual' && (searching || isTrash) ? 'recent' : preferredSort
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
  const local = folder ? folderMode : p.type === 'inbox' ? 'inbox' : undefined
  const tagQuery = !!lib.tags && /(?:^|\s)#/.test(query)
  const searchScope = isTrash
    ? 'trash'
    : local
      ? (searchPreference ?? (hasTagFilter || tagQuery ? local : 'library'))
      : 'library'
  function chooseSearchScope(scope?: SearchPreference) {
    setOverride(scope ? { place: p, generation, scope } : undefined)
    if (scope && (!searching || scope !== searchScope)) {
      s.target(0)
      window.scrollTo({ top: 0 })
    }
  }
  const { childFolders, canGroupFolders, showFolders, source } = folderView(
    contents,
    folderMode,
    searching ? searchScope : undefined,
    onBoard
  )
  const locale = language()
  const images = searching && !isTrash ? s.imageText?.scans : undefined
  const inbox = searching ? searchScope === 'inbox' : p.type === 'inbox'
  const { matching, searchItems } = useMemo(() => {
    if (nonCardTrash || (p.type === 'plan' && !searching)) return { matching: () => [] }
    const available = () =>
      (source ?? lib.items).filter(
        (i) =>
          !!i.trashed === isTrash &&
          (!inCollection || !!collections.ids?.has(i.id)) &&
          (onBoard || !kind || i.kind === kind) &&
          (!inbox || !i.folder)
      )
    if (!searching) return { matching: available }
    const searchItems = available()
    return {
      matching: shelfSearch(searchItems, { folders: lib.folders, tags: lib.tags }, images),
      searchItems,
    }
  }, [
    source,
    inCollection,
    collections.ids,
    lib.items,
    lib.folders,
    lib.tags,
    generation,
    p,
    searching,
    kind,
    isTrash,
    onBoard,
    nonCardTrash,
    inbox,
    images,
  ])
  const searchTags = useMemo(() => {
    const tags = lib.tags
    if (
      !tagQuery ||
      !tags ||
      !searchItems ||
      (searchScope === 'library' && !inCollection && !kind && !hasTagFilter)
    )
      return tags
    const eligible = hasTagFilter ? searchItems.filter(matchTags(tagFilter, tags)) : searchItems
    const counts = countTags(eligible, tags)
    return tags.flatMap((tag) => {
      const count = counts.get(tag.id)
      return count ? [{ ...tag, count }] : []
    })
  }, [tagQuery, lib.tags, searchItems, searchScope, inCollection, kind, hasTagFilter, tagFilter])
  const { candidates, grid } = useMemo(() => {
    const candidates = matching(query, bodyQuery.hits)
    const matches = !onBoard && hasTagFilter ? candidates.filter(matchTags(tagFilter, lib.tags)) : candidates
    // ordered sorts in place. Keep that array local so a new sort also updates virtual rows and keyboard order.
    return { candidates, grid: ordered(matches, sort, order) }
  }, [matching, query, bodyQuery.hits, lib.tags, onBoard, locale, tagFilter, hasTagFilter, sort, order])
  const imageHits = useMemo(
    () => imageMatches(grid, query, lib, images, bodyQuery.hits),
    [grid, query, lib, images, bodyQuery.hits]
  )
  function filterTags(filter: TagFilter) {
    setTags({ place: p, generation, filter })
    s.target(0)
    window.scrollTo({ top: 0 })
  }
  const ids = useMemo(() => grid.map((i) => i.id), [grid])
  const savedShelf = arrival?.place === p && arrival.generation === generation ? arrival.state : undefined
  // Changing the tag filter can also change the search scope. Project the
  // selection onto the new results before paint. Only an untouched selection
  // may bring hidden cards back when the filter clears.
  useLayoutEffect(() => {
    const previous = filteredSelection.current
    filteredSelection.current = undefined
    if (tagSelection?.place !== p || tagSelection.generation !== generation) return
    // Let tab restoration wait for the full result before selecting its visible cards.
    if (savedShelf && savedShelf.filter === tagSelection.filter) {
      if (savedShelf.hidden)
        filteredSelection.current = { all: savedShelf.hidden, visible: savedShelf.selected }
      return
    }
    const all = previous?.visible === s.selected ? previous.all : s.selected
    if (!all.size) return
    const visible = new Set(ids.filter((id) => all.has(id)))
    if (hasTagFilter) filteredSelection.current = { all, visible }
    select(visible)
  }, [tagSelection, p, generation])
  const anchor = useRef(0)
  useEffect(() => {
    anchor.current = 0
  }, [p, query, kind, tagFilter, onBoard, showFolders, lib.generation, searchScope])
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
    if (collections.pending) return
    // Selection belongs to visible cards, including those outside the virtual window.
    select((prev) => {
      if (!prev.size) return prev
      const valid = new Set(ids.filter((id) => prev.has(id)))
      return valid.size === prev.size ? prev : valid
    })
  }, [ids, select, collections.pending])
  // A new interaction during a delayed lookup supersedes the pending view.
  const returning =
    savedShelf &&
    savedShelf.query === query &&
    savedShelf.searchPreference === searchPreference &&
    savedShelf.kind === kind &&
    savedShelf.filter === tagSelection?.filter &&
    savedShelf.view === view &&
    !s.selected.size
      ? savedShelf
      : undefined
  // Reset the outgoing place before a tab fallback restores its filters
  // in the same commit, including when a folder disappears on refresh.
  useLayoutEffect(() => {
    if (!savedShelf) {
      pick('')
      setTags(undefined)
    }
  }, [p, generation])
  // Body matches can arrive after the initial excerpt. Only reinstall a
  // selection once the complete, current result is known.
  const settled = !bodyQuery.pending && !bodyQuery.error && !collections.pending && !collections.error
  useLayoutEffect(() => {
    if (!arrival) return
    if (returning) {
      if (!settled) return
      const next = new Set(ids.filter((id) => returning.selected.has(id)))
      select(next.size === returning.selected.size ? returning.selected : next)
    }
    resume(undefined)
  }, [arrival, returning, ids, settled, select])
  function captureShelf(): ShelfPosition {
    if (returning) return returning
    const saved = filteredSelection.current
    return {
      query,
      searchPreference,
      kind,
      filter: tagFilter,
      selected: s.selected,
      view,
      hidden: saved?.visible === s.selected ? saved.all : undefined,
      scroll: captureScroll(),
    }
  }
  function restoreShelf(place: Place, state: ShelfPosition) {
    resume({ place, generation, state })
    setOverride(state.searchPreference ? { place, generation, scope: state.searchPreference } : undefined)
    pick(state.kind)
    setTags({
      place,
      generation,
      filter: state.filter,
    })
    setView(state.view)
    localStorage.setItem('polka.view', state.view)
    s.search(state.query)
  }
  function chooseSort(v: Sort) {
    resume(undefined)
    setSort({ key: sortKey, sort: v })
    localStorage.setItem(sortKey, v)
  }
  function changeDensity(v: string) {
    resume(undefined)
    localStorage.setItem('polka.density', v)
    setDensity(v)
  }
  function changeFolderMode(next: FolderMode) {
    if (!canGroupFolders || next === folderMode) return
    resume(undefined)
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
    boardTrail.current = undefined
    if (next === 'board') {
      boardMode(lastBoard())
      setTags(undefined)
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
    boardTrail.current = undefined
    setTags(undefined)
    // The tree gives folders and their boards separate destinations.
    if (focus) pick('')
    if (destination.type !== 'plan' && destination.type !== 'trash' && destination.type !== 'collection') {
      boardMode(-1, 'polka.board.' + lib.identity + '.' + scopeOf(destination))
    }
    s.go(destination, focus)
  }
  function visit(b: BoardInfo, focus = 0, trail?: BoardTrail, searching?: ShelfPosition) {
    boardTrail.current = trail
    setTags(undefined)
    const key = 'polka.board.' + lib.identity + '.' + b.scope
    boardMode(b.id, key)
    localStorage.setItem(key + '.last', String(b.id))
    const place: Place =
      b.scope === -1
        ? { type: 'inbox', id: 0 }
        : b.scope
          ? { type: 'folder', id: b.scope }
          : { type: 'all', id: 0 }
    s.go(place, focus)
    if (searching && !focus) restoreShelf(place, searching)
  }
  function chooseBoard(id: number) {
    boardTrail.current = undefined
    boardMode(id)
    localStorage.setItem(boardKey + '.last', String(id))
  }
  function enqueue(targets: number[], point?: DropPoint, board = activeBoard) {
    const destination = board === activeBoard ? target : { key: insertionKey(board) }
    placeOnBoard((prev) => [...prev, { target: destination, ids: Array.from(new Set(targets)), point }])
  }
  function toBoard(targets: number[], origin?: Element | null, source = targets[0]) {
    if (!canPlaceOnBoard || !targets.length || !generation) return
    if (placementPicker) {
      // The item in a closing context menu is transient. Restore the actual
      // card, ellipsis or selection button without scrolling the results.
      const focusOrigin = origin?.closest('.material,.shelf-selection')
        ? origin
        : document.querySelector('[data-itemid="' + source + '"] .material-body')
      show({ type: 'placeBoard', ids: targets, generation, scope, focusOrigin })
      return
    }
    enqueue(targets, undefined, lastBoard())
    changeView('board')
  }
  const fits = useMemo(
    () => !contents || canOrderFolder(contents.cards, showFolders ? saved?.ids : undefined),
    [contents, showFolders, saved?.ids]
  )
  const canArrange =
    supported &&
    !inCollection &&
    !isTrash &&
    !searching &&
    !kind &&
    !hasTagFilter &&
    p.type !== 'plan' &&
    fits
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
    searchPreference,
    showingResults: searching,
    searchScope,
    chooseSearchScope,
    searchTags,
    imageHits,
    collections,
    searchPending: bodyQuery.pending || collections.pending,
    searchError: collections.error || bodyQuery.error,
    retrySearch: collections.error ? collections.retry : bodyQuery.retry,
    candidates,
    tagFilter,
    hasTagFilter,
    filterTags,
    boardTrail,
    boardCanvas,
    captureShelf,
    restoreShelf,
    scroll: settled ? returning?.scroll : undefined,
    lastBoard,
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
    trashTab,
    nonCardTrash,
    groupCount,
    showTrashTab,
    restoreTrashFocus,
    trashCount,
    canArrange,
    arranging: !!optimistic,
    arrange,
    canBoard,
    canPlaceOnBoard,
    placementPicker,
    onBoard,
    boards,
    activeBoard,
    tabBoard,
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
