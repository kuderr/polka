import { lazy, Suspense, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CloudAlert,
  History,
  Layers,
  Link2,
  LoaderCircle,
  Presentation,
  Trash2,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { explain } from '../api'
import { boardCatalog } from '../boardCatalog'
import { language, tr } from '../i18n'
import { keepActiveFocus } from '../MenuItems'
import type { BoardInfo, Library } from '../model'
import { withShortcut } from '../shortcuts'
import { IconButton, Modal, type Actions } from '../ui'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import type { BoardDocument, BoardFile } from './document'
import type { BoardArrivalFocus, BoardLink, BoardLinks, BoardPosition, LinkCanvas } from './linkTypes'
import { activeTrail, hasAnchor, linkVisit, previousBoard, validDestination } from './links'
import { LinkTargets, LinksContext, type LinkTarget } from './LinkCard'
import { BoardBacklinks, IncomingLinks, useIncomingCounts } from './BoardBacklinks'
import { LinkPicker } from './LinkPicker'
import { uid, type Point, type Scene } from './scene'

const Overview = lazy(() => import('./BoardOverview'))
const BoardHistory = lazy(() => import('./BoardHistory'))

export function useBoardLinks() {
  return useContext(LinksContext)!
}

type Destination = { link: BoardLink; back?: boolean; restore?: BoardInfo }
type Dialog =
  | { type: 'picker'; at?: Point }
  | { type: 'incoming'; node?: string }
  | { type: 'history'; origin?: Element | null; detach?: string }
  | { type: 'missing'; request: Destination; board?: BoardInfo; trashed?: boolean }
  | { type: 'overview'; scene: Scene; position: BoardPosition }

function targets(lib: Library) {
  const result = new Map<number, LinkTarget>()
  const trash = lib.trashedBoards ?? []
  const removed = new Set(trash.map((b) => b.id))
  for (const { board, parent } of boardCatalog(
    [...(lib.boards ?? []), ...trash],
    lib.folders,
    tr('Все материалы'),
    tr('Входящие'),
    language()
  ))
    result.set(board.id, { board, parent, trashed: removed.has(board.id) })
  return result
}

// Track the pending visit before async save/catalog work can remove its source.
// Only a successful visit arms this exact content's close-autofocus handoff.
function dialogArrival(
  origin: Element | null,
  content: Element | null,
  releases: Map<EventTarget, () => void>
) {
  let interrupted = false
  const unusable = () =>
    !(origin instanceof HTMLElement) ||
    !origin.isConnected ||
    origin.matches(':disabled') ||
    !!origin.closest('[inert], [hidden]') ||
    !origin.getClientRects().length
  const unchanged = () => {
    const active = document.activeElement
    return (
      !interrupted &&
      (active === origin ||
        (unusable() &&
          (active === content || active === document.body || active === document.documentElement)))
    )
  }
  const focusChanged = () => {
    if (!unchanged()) interrupted = true
  }
  const interaction = () => {
    interrupted = true
  }
  document.addEventListener('focusin', focusChanged, true)
  for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, interaction, true)
  return {
    dispose: () => {
      document.removeEventListener('focusin', focusChanged, true)
      for (const type of ['pointerdown', 'keydown', 'wheel'])
        document.removeEventListener(type, interaction, true)
    },
    accept: (): BoardArrivalFocus => {
      const allowed = !!content?.isConnected && unchanged()
      return {
        closed: allowed ? new Promise<void>((resolve) => releases.set(content!, resolve)) : Promise.resolve(),
        // A destination may mount only after a newer control took focus.
        current: () => allowed && unchanged(),
      }
    },
  }
}

export function useLinkedBoards(s: Store, shelf: Shelf, doc: BoardDocument) {
  const generation = (s.lib.generation ?? s.lib.identity)!
  const id = doc.file.id
  const trail = activeTrail(s.lib, id, shelf.boardTrail.current)
  const [arrival, arrive] = useState(() => {
    const destination = trail?.arrival
    // A recovered local draft can differ from the scene checked before the jump.
    return destination?.node && !hasAnchor(doc.file.scene, destination.node, s.lib) ? undefined : destination
  })
  const previous = previousBoard(s.lib, trail)
  const canvas = useRef<LinkCanvas | null>(null)
  const [dialog, show] = useState<Dialog | undefined>(() =>
    trail?.arrival?.node && !arrival
      ? { type: 'missing', request: { link: { board: id } }, board: doc.file }
      : undefined
  )
  const [busy, wait] = useState(false)
  const running = useRef(false)
  const pending = useRef<AbortController | null>(null)
  const [focusReleases] = useState(() => new Map<EventTarget, () => void>())
  const onCloseAutoFocus = (event: Event) => {
    keepActiveFocus(event)
    const release = event.target && focusReleases.get(event.target)
    if (!release) return
    focusReleases.delete(event.target!)
    // Only a validated visit from this exact dialog replaces trigger return.
    // Ordinary closes and unsuccessful visits keep their existing behaviour.
    event.preventDefault()
    release()
  }
  const locale = language()
  const enabled = Array.isArray(s.lib.tags) && !!s.lib.boards?.length
  const incomingCounts = useIncomingCounts(s, id, enabled)
  const incoming = {
    counts: incomingCounts.counts,
    loading: incomingCounts.loading,
    open: (node: string) => {
      if (enabled && !busy && !dialog && active() && doc.file.scene.nodes.some((b) => b.id === node)) {
        incomingCounts.retry()
        show({ type: 'incoming', node })
      }
    },
  }
  const hasLinks = doc.file.scene.nodes.some((b) => b.link)
  const catalog = useMemo(
    () => (hasLinks || dialog?.type === 'picker' ? targets(s.lib) : new Map<number, LinkTarget>()),
    [s.lib.boards, s.lib.trashedBoards, s.lib.folders, hasLinks, dialog?.type, locale]
  )
  // Arrival is consumed by this editor exactly once. Later remote edits or
  // a manual reload must not jump the camera back to an old anchor.
  useLayoutEffect(() => {
    if (trail) {
      // Show can target a board the user has already reopened. Its editor
      // remains mounted, so the initial state above won't see this arrival.
      if (trail.file && doc.file.version < trail.file.version) return
      if (trail.arrival?.node && hasAnchor(doc.file.scene, trail.arrival.node, s.lib)) arrive(trail.arrival)
      delete trail.file
      delete trail.arrival
    }
  }, [trail, doc])
  useLayoutEffect(() => () => pending.current?.abort(), [])

  function active() {
    const current = s.latest()
    return s.activeBoardDocument.current === doc && (current.generation ?? current.identity) === generation
  }

  async function guard(run: () => Promise<void>) {
    if (running.current || !canvas.current || !active()) return
    running.current = true
    wait(true)
    try {
      await canvas.current.finish()
      if (!active()) return
      if (!(await doc.flush())) {
        // Leave the editor's retry, copy and reload controls reachable.
        if (active()) show(undefined)
        return
      }
      if (!active() || doc.dirty) return
      await run()
    } catch (error) {
      if (active()) {
        toast.error(explain(error))
        await s.refresh()
      }
    } finally {
      running.current = false
      pending.current = null
      wait(false)
    }
  }

  function go(request: Destination) {
    const origin = document.activeElement
    const content = dialog ? (origin?.closest('[data-slot="dialog-content"]') ?? null) : null
    const handoff = dialog ? dialogArrival(origin, content, focusReleases) : null
    void guard(async () => {
      const { link, back, restore } = request
      function destination() {
        const lib = s.latest()
        const found = lib.boards?.find((b) => b.id === link.board)
        if (!found) {
          const removed = lib.trashedBoards?.find((b) => b.id === link.board)
          show({ type: 'missing', request, board: removed, trashed: !!removed })
        }
        return found
      }
      if (restore) {
        await s.api.rpc('restoreBoard', { id: restore.id, version: restore.version })
        await s.refresh()
        if (!active()) return
      }
      const board = destination()
      if (!board || !canvas.current) return
      const position = canvas.current.capture()
      // Pin the destination before leaving the source. Never let a racing
      // delete resolve to the next board in the same folder.
      const same = board.id === doc.file.id
      let file = doc.file
      if (!same) {
        pending.current = new AbortController()
        try {
          file = await s.api.rpc<BoardFile>('board', { id: board.id }, pending.current.signal)
        } catch (error) {
          if (!active()) return
          await s.refresh()
          if (!active() || !destination()) return
          throw error
        }
      }
      if (!active() || doc.dirty || !canvas.current) return
      const latest = s.latest()
      const live = destination()
      if (!live) return
      validDestination(live, file)
      if (link.node && !hasAnchor(file.scene, link.node, latest)) {
        show({ type: 'missing', request, board: live })
        return
      }
      const next = linkVisit(latest, doc.file.id, position, link, trail, back)
      if (next.arrival && handoff) next.arrival.focus = handoff.accept()
      show(undefined)
      if (same) {
        shelf.boardTrail.current = next
        arrive(next.arrival)
      } else {
        next.file = file
        shelf.visit(live, 0, next)
      }
    }).finally(() => handoff?.dispose())
  }
  const history =
    s.lib.boardHistory && id > 0
      ? (origin?: Element | null, detach?: string) =>
          void guard(async () => show({ type: 'history', origin, detach }))
      : undefined
  const links: BoardLinks = {
    detach: history && ((node, origin) => history(origin, node)),
    enabled,
    canvas,
    arrival,
    pick: (at) => show({ type: 'picker', at }),
    open: (link) => go({ link }),
    back: previous ? () => go({ link: { board: previous.board }, back: true }) : undefined,
  }
  const actions: Actions = [
    !!history && { name: tr('История доски'), icon: <History />, on: history },
    enabled && {
      name: tr('Ссылка на доску'),
      icon: <Presentation />,
      on: () => links.pick(),
    },
    enabled &&
      id > 0 && {
        name: tr('Входящие ссылки'),
        icon: <Link2 />,
        on: () => {
          incomingCounts.retry()
          show({ type: 'incoming' })
        },
      },
    hasLinks && {
      name: tr('Развернуть всё'),
      icon: <Layers />,
      on: () => {
        if (canvas.current)
          show({ type: 'overview', scene: canvas.current.visible(), position: canvas.current.capture() })
      },
    },
  ]
  const close = () => {
    if (!running.current) show(undefined)
  }
  const back = links.back && (
    <IconButton
      label={withShortcut(tr('Назад'), 'boardBack')}
      className="board-back size-8"
      disabled={busy}
      onClick={links.back}
    >
      <ArrowLeft />
    </IconButton>
  )
  const panels =
    dialog?.type === 'picker' ? (
      <LinkPicker
        s={s}
        doc={doc}
        catalog={catalog}
        close={close}
        choose={(link) => {
          if (!active() || !s.latest().boards?.some((b) => b.id === link.board)) {
            toast.error(tr('Доска не найдена'))
            return
          }
          canvas.current?.insert(
            { id: uid(), kind: 'note', x: 0, y: 0, w: 246, h: 154, tone: 'paper', link },
            dialog.at
          )
          close()
        }}
      />
    ) : dialog?.type === 'history' ? (
      <Suspense fallback={<LoaderCircle className="animate-spin" />}>
        <BoardHistory
          key={generation + '.' + id}
          s={s}
          doc={doc}
          shelf={shelf}
          close={close}
          open={links.open}
          active={active}
          origin={dialog.origin}
          detach={dialog.detach}
          onCloseAutoFocus={onCloseAutoFocus}
        />
      </Suspense>
    ) : dialog?.type === 'incoming' ? (
      <BoardBacklinks
        key={generation + '.' + id + '.' + (dialog.node ?? '')}
        s={s}
        file={doc.file}
        node={dialog.node}
        retryCounts={incomingCounts.retry}
        close={close}
        onCloseAutoFocus={onCloseAutoFocus}
        open={links.open}
      />
    ) : dialog?.type === 'missing' ? (
      <Modal
        title={
          !dialog.board
            ? tr('Доска не найдена')
            : dialog.trashed
              ? tr('Доска в корзине')
              : tr('Блок недоступен')
        }
        width="board-link-message sm:max-w-sm wrap-anywhere"
        close={close}
        onCloseAutoFocus={onCloseAutoFocus}
        showCloseButton={!!dialog.board && !busy}
      >
        {dialog.board && (
          <div className="min-w-0">
            <p className="text-sm font-medium">{dialog.board.name}</p>
            <p className="muted">
              {[catalog.get(dialog.board.id)?.parent, '#' + dialog.board.id].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}
        <div className="board-link-actions">
          <Button variant="outline" disabled={busy} onClick={close}>
            {dialog.board ? tr('Отмена') : tr('Закрыть')}
          </Button>
          {dialog.board &&
            (dialog.trashed ? (
              <Button disabled={busy} onClick={() => go({ ...dialog.request, restore: dialog.board })}>
                <Undo2 />
                {tr('Восстановить и открыть')}
              </Button>
            ) : (
              <Button
                disabled={busy}
                onClick={() =>
                  dialog.request.link.board === id
                    ? close()
                    : go({ link: { board: dialog.request.link.board } })
                }
              >
                <Presentation />
                {tr('Открыть доску')}
              </Button>
            ))}
        </div>
      </Modal>
    ) : dialog?.type === 'overview' ? (
      <Suspense
        fallback={
          <div
            className="absolute inset-0 z-10 grid place-items-center"
            role="status"
            aria-label={tr('Общая карта')}
          >
            <LoaderCircle className="animate-spin text-muted-foreground" />
          </div>
        }
      >
        <Overview
          s={s}
          file={{ ...doc.file, scene: dialog.scene }}
          position={dialog.position}
          close={close}
          onCloseAutoFocus={onCloseAutoFocus}
          open={links.open}
        />
      </Suspense>
    ) : null
  return {
    actions,
    history,
    panels,
    back,
    busy,
    blocked: !!dialog || busy,
    afterSave: (run: (canvas: LinkCanvas) => void) =>
      void guard(async () => {
        if (canvas.current) run(canvas.current)
      }),
    visit: (board: BoardInfo) =>
      void guard(async () => {
        const live = s.latest().boards?.find((b) => b.id === board.id)
        if (!live) throw Error(tr('Доска не найдена'))
        shelf.visit(live)
      }),
    wrap: (children: React.ReactNode) => (
      <LinksContext.Provider value={links}>
        <IncomingLinks.Provider value={incoming}>
          <LinkTargets.Provider value={catalog}>{children}</LinkTargets.Provider>
        </IncomingLinks.Provider>
      </LinksContext.Provider>
    ),
  }
}

export function UnavailableBoard({
  s,
  shelf,
  retry,
  error,
}: {
  s: Store
  shelf: Shelf
  retry: () => void
  error: string
}) {
  const trail = activeTrail(s.lib, shelf.activeBoard, shelf.boardTrail.current)
  const removed = s.lib.trashedBoards?.find((b) => b.id === shelf.activeBoard)
  const [busy, wait] = useState(false)
  const returnTo = trail?.steps
    .slice()
    .reverse()
    .find((step) => s.lib.boards?.some((b) => b.id === step.board))
  return (
    <div className="loading-board">
      <div className="empty small-empty board-unavailable">
        {removed ? <Trash2 /> : <CloudAlert />}
        {error && !removed ? (
          <p role="alert">{error}</p>
        ) : (
          <h2 role="status">{removed ? tr('Доска в корзине') : tr('Доска не найдена')}</h2>
        )}
        {removed && (
          <p>
            {removed.name} · #{removed.id}
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          {returnTo && trail && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                const latest = s.latest()
                if (!activeTrail(latest, shelf.activeBoard, trail)) return
                const board = latest.boards?.find((b) => b.id === returnTo.board)
                if (board)
                  shelf.visit(board, 0, {
                    generation: trail.generation,
                    target: board.id,
                    steps: trail.steps.slice(0, trail.steps.indexOf(returnTo)),
                    arrival: { position: returnTo.position },
                  })
              }}
            >
              <ArrowLeft />
              {tr('Назад')}
            </Button>
          )}
          {removed ? (
            <Button
              disabled={busy}
              onClick={async () => {
                wait(true)
                await s.run(() => s.api.rpc('restoreBoard', { id: removed.id, version: removed.version }))
                await s.refresh()
                wait(false)
                retry()
              }}
            >
              <Undo2 />
              {tr('Восстановить')}
            </Button>
          ) : !error && trail ? (
            <Button variant="outline" onClick={() => shelf.visitShelf(s.place)}>
              {tr('Полка')}
            </Button>
          ) : (
            <Button variant="outline" onClick={retry}>
              {tr('Повторить')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
