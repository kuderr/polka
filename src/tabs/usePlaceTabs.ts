import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { closeQuick as closeWindow, explain, native, quickMode } from '../api'
import { language, tr } from '../i18n'
import type { BoardTrail } from '../board/linkTypes'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import type { Library } from '../model'
import type { TabPosition } from './position'
import {
  available,
  boardLocation,
  catalog,
  closeTab,
  keyOf,
  openTab,
  reconcile,
  startTabs,
  type Location,
  type Tabs,
} from './places'

type Session = Tabs<TabPosition>
type Navigate = (session: Session, shelf: Shelf) => void
type Visit = {
  focus?: number
  trail?: BoardTrail
  targets?: number[]
  mode?: Shelf['mode']
}
const generation = (lib: Library) => lib.generation ?? lib.identity

function capture(shelf: Shelf, tabs: Session): TabPosition | undefined {
  if (!shelf.onBoard) {
    const trail = shelf.boardTrail.current
    return {
      shelf: shelf.captureShelf(),
      position: trail?.arrival?.position,
      undo: trail?.arrival?.undo,
      steps: trail?.steps,
    }
  }
  const canvas = shelf.boardCanvas.current
  // A second switch may preempt the network read for this board. Keep the
  // previous position until the editor is actually mounted.
  if (!canvas) return tabs.open.find(({ to }) => keyOf(to) === tabs.recent[0])?.state
  return { position: canvas.capture(), steps: shelf.boardTrail.current?.steps, undo: canvas.undo() }
}

export function usePlaceTabs(store: Store, source: Shelf) {
  const { lib, api } = store
  const allowed = !!lib.rev && !quickMode && !store.accessLost
  const id = generation(lib)
  const current = useMemo(
    () =>
      source.tabBoard !== undefined
        ? boardLocation({ id: source.tabBoard, scope: source.scope })
        : store.place,
    [source.tabBoard, source.scope, store.place]
  )
  const [session, setSession] = useState(() => ({ api, allowed, tabs: startTabs<TabPosition>(current) }))
  const set = (tabs: Session) => setSession({ api, allowed, tabs })
  const [picker, setPicker] = useState(false)
  const request = useRef(0)
  const restoreFocus = useRef(false)
  const reset = session.api !== api || session.allowed !== allowed
  const rules = source.collections.rules
  const tabs = useMemo(
    () => (reset ? startTabs<TabPosition>(current) : reconcile(session.tabs, lib, current, rules)),
    [reset, session.tabs, lib, current, rules]
  )
  const multiple = tabs.open.length > 1
  const active = tabs.recent[0]
  const locale = language()
  const directory = useMemo(
    () => (multiple || picker || tabs.closed.length ? catalog(lib, rules) : undefined),
    [
      multiple,
      picker,
      !!tabs.closed.length,
      lib.folders,
      lib.boards,
      lib.trashedBoards,
      lib.plans,
      locale,
      rules,
      id,
    ]
  )
  const latest = useRef({ store, source, tabs, open, leave })
  useLayoutEffect(() => {
    latest.current = { store, source, tabs, open, leave }
    // A tree click or a background open can leave an ordinary board in a
    // tab. Pin it too so an external move or deletion cannot redirect edits.
    if (multiple && source.activeBoard && !source.boardTrail.current)
      source.boardTrail.current = { generation: id!, target: source.activeBoard, steps: [] }
    if (restoreFocus.current) {
      restoreFocus.current = false
      if (!document.querySelector('[data-state=open]:is([role=dialog],[role=alertdialog],[role=menu])'))
        document
          .querySelector<HTMLElement>('.place-tabs [aria-selected=true], .place-new')
          ?.focus({ preventScroll: true })
    }
    if (reset) {
      request.current++
      if (picker) setPicker(false)
    }
    if (session.tabs !== tabs) {
      // When a deletion redirects the shelf to an existing tab, apply its
      // snapshot just as if the user had selected the tab directly.
      if (!reset && session.tabs.recent[0] !== active && session.tabs.recent.includes(active)) {
        request.current++
        activate(tabs)
      } else set(tabs)
    }
  })

  function pick(open: boolean) {
    if (open) request.current++
    setPicker(open)
  }

  // Only the most recent request may leave the editor. Flushing also covers
  // the first save of a blank board, whose durable ID arrives asynchronously.
  async function leave(run: Navigate, verify = true) {
    const ticket = ++request.current
    const doc = store.activeBoardDocument.current
    const same = () =>
      ticket === request.current &&
      latest.current.store.api === api &&
      generation(store.latest()) === id &&
      !latest.current.store.accessLost &&
      (!doc || doc === store.activeBoardDocument.current)
    try {
      if (doc) {
        await source.boardCanvas.current?.finish()
        if (!same() || !(await doc.flush()) || doc.dirty) return
      }
      if (verify) {
        let valid = false
        await store.refresh(api, false, () => {
          valid = true
        })
        if (!valid) return
      }
      if (!same() || store.activeBoardDocument.current?.dirty) return
      const { tabs, source: live } = latest.current
      const created = doc?.file.id && current.type === 'board' && !current.id
      if (tabs.recent[0] !== active && !created) return
      const destination = created ? boardLocation(doc.file) : current
      run(reconcile(tabs, store.latest(), destination, live.collections.rules), live)
    } catch (error) {
      if (same()) toast.error(explain(error))
    }
  }

  function activate(next: Session, { focus = 0, trail, targets, mode }: Visit = {}) {
    const tab = next.open.find(({ to }) => keyOf(to) === next.recent[0])!
    const { to, state } = tab
    const live = store.latest()
    const shelf = latest.current.source
    if (!available(live, to, shelf.collections.rules)) return
    const board = to.type === 'board' ? live.boards?.find((b) => b.id === to.id) : undefined
    if (targets && (to.type !== 'board' || (board?.scope ?? to.scope) !== shelf.scope)) return
    restoreFocus.current = !focus && !trail
    set(next)
    if (to.type === 'board') {
      // Pin the ID while loading. In particular a racing deletion must not
      // silently route an edit to the next board in the same folder.
      const back = trail
        ? {
            ...trail,
            arrival: { ...trail.arrival, undo: state?.undo },
          }
        : board && {
            generation: id!,
            target: board.id,
            steps: state?.steps ?? [],
            arrival: state?.position ? { position: state.position, tab: true, undo: state.undo } : undefined,
          }
      // A link or explicit placement needs the canvas, even when a search
      // temporarily covered it. Queue only after the destination is verified.
      if (targets) shelf.enqueue(targets, undefined, to.id)
      const search = trail || targets || mode === 'board' ? undefined : state?.shelf
      shelf.visit(board ?? { ...to, name: tr('Доска'), version: 0 }, focus, back, search)
    } else {
      const place = { ...to }
      shelf.visitShelf(place, focus)
      if (state?.shelf && !focus) shelf.restoreShelf(place, state.shelf)
      if (mode && mode !== 'board') shelf.changeView(mode)
    }
  }

  function open(to: Location, mode: 'open' | 'restore' | 'background' = 'open', visit?: Visit) {
    if (!allowed) return
    request.current++
    if (keyOf(to) === active) return
    if (mode === 'background') {
      if (available(store.latest(), to, rules)) set(openTab(tabs, to, undefined, 'background'))
      return
    }
    void leave((before, shelf) => {
      if (mode === 'restore' && !before.closed.some((t) => keyOf(t.to) === keyOf(to))) return
      activate(openTab(before, to, capture(shelf, before), mode), visit)
    })
  }
  function close(key = active) {
    request.current++
    if (!multiple) {
      if (!native) return
      // Sign-in, startup and denied access have no tab session. Keep the
      // existing window/tray path, protecting any outstanding board edits.
      const close = () => {
        void store.run(closeWindow)
      }
      if (!allowed && !store.activeBoardDocument.current?.dirty) close()
      else void leave(close, false)
    } else if (key !== active) {
      restoreFocus.current = !!document.activeElement?.closest('.place-tabs')
      set(closeTab(tabs, key))
    } else
      void leave((before, shelf) => {
        const next = closeTab(before, before.recent[0], capture(shelf, before))
        if (next !== before) activate(next)
      })
  }
  function restore(to = tabs.closed[0]?.to) {
    if (to) open(to, 'restore')
  }

  // Notifications and async actions can outlive their source tab. Resolve
  // the active editor and the destination when the user follows the action,
  // while keeping the request bound to the library that offered it.
  function visit(to: Location, run: Navigate, options?: Visit) {
    const live = latest.current
    if (
      live.store.api !== api ||
      live.store.accessLost !== store.accessLost ||
      generation(live.store.latest()) !== id
    )
      return
    const key = keyOf(to)
    if (key !== live.tabs.recent[0] && live.tabs.recent.includes(key)) return live.open(to, 'open', options)
    if (live.store.activeBoardDocument.current?.dirty) void live.leave(run, false)
    else {
      request.current++
      run(live.tabs, live.source)
    }
  }
  const boardTarget = () => boardLocation({ id: source.lastBoard(), scope: source.scope })
  const shelf: Shelf = {
    ...source,
    visit: (board, focus, trail) =>
      visit(boardLocation(board), (_, live) => live.visit(board, focus, trail), { focus, trail }),
    visitShelf: (place, focus) => visit(place, (_, live) => live.visitShelf(place, focus), { focus }),
    toBoard: (...args) => {
      if (source.placementPicker || !multiple) return source.toBoard(...args)
      visit(boardTarget(), (_, live) => live.toBoard(...args), { targets: args[0] })
    },
    changeView: (mode) => {
      if (mode === 'board' && !source.onBoard)
        visit(boardTarget(), (_, live) => live.changeView(mode), { mode })
      else if (mode !== 'board' && source.onBoard)
        visit(store.place, (_, live) => live.changeView(mode), { mode })
      else source.changeView(mode)
    },
  }
  const go: Store['go'] = (place, focus) =>
    visit(place, (tabs, live) => (tabs.open.length > 1 ? live.visitShelf : store.go)(place, focus), { focus })
  const s: Store = {
    ...store,
    go,
    addPlan: (ids, plan) => store.addPlan(ids, plan, go),
    search: (value) => {
      if (value && source.activeBoard && source.boardCanvas.current) {
        const canvas = source.boardCanvas.current
        source.boardTrail.current = {
          generation: id!,
          target: source.activeBoard,
          steps: source.boardTrail.current?.steps ?? [],
          arrival: { position: canvas.capture(), undo: canvas.undo(), tab: true },
        }
      }
      store.search(value)
    },
  }
  return { s, shelf, tabs, active, multiple, directory, allowed, picker, pick, open, close, restore }
}

export type PlaceTabs = ReturnType<typeof usePlaceTabs>
