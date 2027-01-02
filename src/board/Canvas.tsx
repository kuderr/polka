import { language, tr } from '../i18n.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, Plus, Presentation, Tags } from 'lucide-react'
import {
  ReactFlow,
  useReactFlow,
  useReactFlowStoreApi,
  Background,
  BackgroundVariant,
  ConnectionMode,
  SelectionMode,
  type Connection,
  type Viewport,
} from '@xyflow/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { isEditable, cmdKey } from '../model'
import { Modal, Preview, type Action } from '../ui'
import { cardShareActions } from '../CardShare'
import { copyMarkdown } from '../share'
import { explain, openLink } from '../api'
import { offerContext } from '../ContextActions'
import { reduced } from '../Motion'
import { Context, nodeTypes, edgeTypes, type CardNode, type LinkEdge, pack, withPorts } from './Flow'
import { useBoardView } from './useBoardView'
import { cameraRequests } from './cameraRequests'
import { minZoom, maxZoom, useBoardGestures } from './useBoardGestures'
import { useBoardFind } from './BoardFind'
import { useBoardLinks } from './BoardLinks'
import { useNeighbors } from './Neighbors'
import { DirectionContext, useDirections } from './directions/DirectionControls'
import { viewActions } from './ViewOptions'
import { useGraph } from './useGraph'
import { boardItemIds, boardItems, cardSizes } from './images'
import { boardCardOrigin, boardCardSequence } from './cardSequence'
import { useImageDetails } from './detail'
import { Tools, ShelfPicker, icons, toolNames } from './Tools'
import { canvasActions, selectionActions } from './actions'
import { resolveShortcut, shortcutLabel } from '../shortcuts.ts'
import { dragKind, dragIds } from '../drag'
import { Paint } from './Paint'
import { EraseBox } from './EraseBox'
import { ConnectionPreview, nearestPort } from './ConnectionPreview'
import type { BoardProps } from './Board'
import type { BoardDocument } from './document'
import {
  bounds,
  makeCards,
  makeBlock,
  isShape,
  round,
  sides,
  uid,
  type Block,
  type Point,
  type Side,
  type Tool,
  type Tone,
  type Wire,
} from './scene'

type Props = BoardProps & { doc: BoardDocument; snap: boolean; shareSelection: (ids: Set<string>) => Action }
const motion = () => (reduced() ? 0 : 225)
const middleButton = [1]
const openOverlay = () =>
  document.querySelector(
    '[data-state="open"]:is([role=menu],[role=listbox],[role=dialog],[role=alertdialog],[data-slot=popover-content])'
  )
const unmodified = (e: Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>) =>
  !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey
function camera(key: string): Viewport | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    if (v && isFinite(v.x) && isFinite(v.y) && v.zoom >= minZoom && v.zoom <= maxZoom) return v
  } catch {
    /* use fit-to-content */
  }
}
export function Canvas({ s, shelf, doc, show, blocked, snap, findLibrary, shareSelection }: Props) {
  const nodes = doc.file.scene.nodes
  const { placed, cardKey } = useMemo(() => {
    const placed = boardItemIds(nodes)
    return { placed, cardKey: [...placed].join(',') }
  }, [nodes])
  // Moving a block or typing in a note leaves the card IDs unchanged. Avoid
  // scanning the catalog again and keep only the items referenced by this board.
  const items = useMemo(() => boardItems(placed, s.lib.items), [s.lib.items, cardKey])
  const latest = useRef(s.lib.items)
  latest.current = s.lib.items
  const links = useBoardLinks()
  const returning = !s.targetItem ? links.arrival?.position : undefined
  const g = useGraph(doc, items, returning?.selection, links.arrival?.undo)
  const placing = useRef(Promise.resolve())
  const flow = useReactFlow<CardNode, LinkEdge>()
  const surface = useRef<HTMLDivElement>(null)
  const updateImages = useImageDetails(surface, s.api, items, g.version)
  const [tool, setTool] = useState<Tool>('select')
  const [picker, toggle] = useState<boolean | Point>(false)
  const [connecting, connect] = useState('')
  const { optionsStore, connectionStore, selectionStore } = useReactFlowStoreApi()
  const reconnect = useRef<Wire | undefined>(undefined)
  const canceled = useRef(false)
  function cancelWire() {
    const { connection, connectionClickStartHandle } = connectionStore.getState()
    if (connectionClickStartHandle) optionsStore.getState().updateConnectionClickStart(null)
    if (connection.inProgress) {
      reconnect.current = undefined
      canceled.current = true
      optionsStore.getState().cancelConnection()
    }
    return connection.inProgress || !!connectionClickStartHandle
  }
  const [label, caption] = useState<Wire>()
  const [backgroundOpen, showBackground] = useState(false)
  const [fill, setFill] = useState<Tone>('yellow'),
    [pen, setPen] = useState<Tone>('ink')
  const [weight, penSize] = useState(6)
  const [ready, start] = useState(false)
  const [viewportKey] = useState(() => 'polka.camera.' + s.lib.identity + '.')
  const [initial] = useState(() => returning?.viewport ?? camera(viewportKey + doc.file.id))
  const [zoom, setZoom] = useState(initial?.zoom || 1)
  const [space, hold] = useState(false)
  const spaceNode = useRef<HTMLElement | null>(null)
  const spaceHeld = useRef(false)
  const dragged = useRef(false)
  const outsidePress = useRef<{
    id: string
    pointer: number
    x: number
    y: number
    released: boolean
  } | null>(null)
  const outsideClick = useRef('')
  const [requests] = useState(cameraRequests)
  function manual() {
    spaceNode.current = null
    requests.begin()
  }
  useBoardGestures(surface, manual)
  const paint = tool === 'ink' || tool === 'note' || tool === 'text' || isShape(tool)
  const darkInk = tool === 'ink' || tool === 'text' || tool === 'connect'
  const tone = darkInk ? pen : fill
  const hand = space || tool === 'pan'
  const selecting = tool === 'select' && !hand
  const noContent = !g.graph.nodes.length && tool === 'select' && !picker && !shelf.queued?.length && !space
  const before = useRef<string>('')
  const view = useBoardView(
    s,
    doc,
    g,
    items,
    {
      current: flow.getViewport,
      restore: moveCamera,
      fit,
      frame,
    },
    returning
  )
  const directions = useDirections(s, doc, g, view, items)
  const find = useBoardFind({
    api: s.api,
    view,
    full: g.graph,
    items,
    blocked,
    fit: (nodes) => fit(nodes, true, true),
    restore: (v) => moveCamera(v, true),
    focus: focusCanvas,
    library: findLibrary,
  })
  const large = find.graph.nodes.length > 400
  const flowNodes = useMemo(
    () => (large ? find.graph.nodes.map(withPorts) : find.graph.nodes),
    [find.graph.nodes, large]
  )
  const selected = useMemo(() => g.selection(), [g.graph])
  const beforeBox = useRef(selected)
  function cancelBox() {
    // React Flow normally clears the rectangle on pointerup. A cancelled
    // pointer or a window switch can leave it following the next hover.
    if (!selectionStore.getState().userSelectionRect) return
    selectionStore.setState({ userSelectionRect: null })
    optionsStore.setState({ userSelectionActive: false })
    g.select(beforeBox.current)
  }
  const neighbors = useNeighbors(view, selected, items, reveal)
  const canFollow =
    view.focused && tool === 'select' && !picker && !blocked && !label && !g.editing && !find.active
  function openFind() {
    choose('select')
    find.open()
  }
  function focusCanvas(id?: string, previous?: HTMLElement | null, current?: () => boolean) {
    return requestAnimationFrame(() => {
      const area = surface.current
      // The next command can already have opened a dialog while the camera
      // was moving. Its input must keep focus, including for the next Esc.
      if (
        !area ||
        (current && !current()) ||
        find.origin.current ||
        openOverlay() ||
        isEditable(document.activeElement)
      )
        return
      if (id && !g.selection().has(id)) return
      if (previous?.isConnected && previous !== document.body && previous.getClientRects().length) {
        previous.focus({ preventScroll: true })
        return
      }
      const target =
        id &&
        area.querySelector<HTMLElement | SVGElement>(
          ':is(.react-flow__node,.react-flow__edge)[data-id="' + CSS.escape(id) + '"]:not(.outside-focus)'
        )
      const element = target || area.querySelector<HTMLElement>('.react-flow')
      element?.focus({ preventScroll: true })
    })
  }
  function moveCamera(viewport: Viewport, instant = false) {
    requests.begin()
    // XYFlow's zero-duration path calls D3 zoom.transform on the selection;
    // D3 interrupts pending transitions before applying the instant transform.
    void flow.setViewport(viewport, { duration: instant ? 0 : motion() })
  }
  function reveal(node: Block, closed?: Promise<void>) {
    const area = surface.current
    if (!area) return
    const request = requests.begin()
    const origin = document.activeElement
    const current = () =>
      requests.current(request) &&
      (document.activeElement === origin ||
        (document.activeElement === document.body &&
          origin instanceof HTMLElement &&
          (!origin.isConnected || !origin.getClientRects().length)))
    const v = flow.getViewport()
    const left = node.x * v.zoom + v.x
    const top = node.y * v.zoom + v.y
    if (
      left < 72 ||
      top < 104 ||
      left + node.w * v.zoom > area.clientWidth - 20 ||
      top + node.h * v.zoom > area.clientHeight - 114
    ) {
      const zoom = Math.min(v.zoom, frame([node])?.zoom ?? v.zoom)
      void Promise.all([
        flow.setViewport(
          {
            x: area.clientWidth / 2 - (node.x + node.w / 2) * zoom,
            y: area.clientHeight / 2 - (node.y + node.h / 2) * zoom,
            zoom,
          },
          { duration: motion() }
        ),
        closed,
      ]).then(([completed]) => {
        // A virtualized target is mounted only after it enters the viewport.
        if (completed && current()) focusCanvas(node.id, undefined, current)
      })
      return
    }
    // A previous distant reveal may still be moving even though this new
    // target is already visible. Stop that transition without moving the view.
    // Wait for the outgoing menu too: Radix's queued Home/End focus must
    // finish before focus is handed to an already-visible branch target.
    void Promise.all([flow.setViewport(v, { duration: 0 }), closed]).then(([completed]) => {
      if (completed && current()) focusCanvas(node.id, undefined, current)
    })
  }
  function materialIds(ids: Set<string>) {
    const result = new Set<number>()
    for (const node of g.current.current.nodes) {
      const item = node.data.block.item
      if (!ids.has(node.id) || !item) continue
      const material = items.get(item)
      if (material && !material.trashed) result.add(item)
    }
    return [...result]
  }
  function extras(ids: Set<string>) {
    if (!ids.size) return []
    const actions: Action[] = []
    const link = ids.size === 1 && g.current.current.nodes.find((n) => ids.has(n.id))?.data.block.link
    if (link)
      actions.push({
        name: tr('Открыть доску'),
        icon: <Presentation />,
        on: () => links.open(link),
        shortcut: 'Enter',
      })
    const cards = materialIds(ids)
    if (s.lib.tags && cards.length)
      actions.push({
        name: tr('Теги'),
        icon: <Tags />,
        shortcut: shortcutLabel('tags'),
        on: () => show({ type: 'tags', ids: cards }),
      })
    actions.push(shareSelection(ids), ...directions.actions(ids))
    return actions
  }
  function anchor(node?: string) {
    return node ? { board: doc.file.id, node } : undefined
  }
  // The keyboard, toolbar and context menu must all reveal the new selection.
  const commands = {
    ...g,
    clone() {
      const count = g.current.current.nodes.length
      g.clone()
      if (g.current.current.nodes.length > count) view.reset()
    },
  }
  function fitVisible() {
    const area = view.area
    const { nodes } = pack(g.current.current)
    fit(area ? nodes.filter((n) => area.nodes.has(n.id)) : nodes)
  }
  function choose(v: Tool) {
    connect('')
    g.finish()
    toggle(false)
    setTool(v)
    if (v !== 'select') g.select(new Set())
  }
  function togglePicker() {
    const next = !picker
    choose('select')
    toggle(next)
  }
  function add(b: Block) {
    view.reset()
    const type = b.kind === 'note' || b.kind === 'text'
    if (b.kind !== 'ink') choose('select')
    g.add([b], type)
    if (b.kind === 'ink') g.select(new Set())
  }
  function center() {
    const rect = surface.current!.getBoundingClientRect()
    return flow.screenToFlowPosition(
      { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      { snapToGrid: snap }
    )
  }
  function frame(nodes: Block[], preview = false) {
    if (!nodes.length || !surface.current) return
    const area = surface.current.getBoundingClientRect()
    const panel = preview && surface.current.querySelector('.board-find')?.getBoundingClientRect()
    const inset = panel ? Math.min(area.height * 0.6, panel.bottom - area.top + 10) : 0
    const box = bounds(nodes, preview ? 24 : 52)
    const scale = Math.min(
      1.05,
      Math.max(
        minZoom,
        Math.min(
          (area.width - (preview ? 24 : 70)) / box.width,
          (area.height - inset - (preview ? 32 : 94)) / box.height
        )
      )
    )
    return {
      x: area.width / 2 - (box.x + box.width / 2) * scale,
      y: (area.height + inset) / 2 - (box.y + box.height / 2) * scale,
      zoom: scale,
    }
  }
  function fit(nodes = pack(g.current.current).nodes, instant = false, preview = false) {
    const viewport = frame(nodes, preview)
    if (viewport) moveCamera(viewport, instant)
  }
  function insert(ids: number[], where?: Point) {
    if (!surface.current) return
    if (ids.length > 3000) {
      toast.error(tr('Выбери до 3000 карточек для одной доски'))
      return
    }
    view.reset()
    const point = where ?? center()
    choose('select')
    // Keep batches in user order. A slow cover must not replace a later edit
    // or split one insertion into separate undo steps.
    placing.current = placing.current
      .then(() => place(ids, point, !!where))
      .catch((error) => {
        if (surface.current) toast.error(explain(error))
      })
    return placing.current
  }
  async function place(ids: number[], point: Point, dropped: boolean) {
    if (!surface.current) return
    // Dropped and newly captured cards are not in the board's index yet.
    // Recheck the batch if a refresh arrives while covers are being measured.
    const requested = new Set(ids)
    let catalog = latest.current
    let batch = boardItems(requested, catalog)
    function current(id: number) {
      if (catalog !== latest.current) {
        catalog = latest.current
        batch = boardItems(requested, catalog)
      }
      return batch.get(id)
    }
    const existing = new Set(g.current.current.nodes.map((n) => n.data.block.item))
    const covers = [...requested].filter((id) => !existing.has(id) && current(id)?.cover)
    const sizes = covers.length ? await cardSizes(s.api, covers, current, () => !!surface.current) : undefined
    if (!surface.current) return
    const valid = ids.filter((id) => {
      const item = current(id)
      return item && !item.trashed
    })
    if (!valid.length) return
    const scene = pack(g.current.current)
    const cards = makeCards(scene, valid, point, sizes)
    if (!cards.length) {
      const validIds = new Set(valid)
      const on = scene.nodes.filter((n) => n.item && validIds.has(n.item))
      g.select(new Set(on.map((b) => b.id)))
      fit(on)
      return
    }
    g.add(cards)
    if (cards.length > 1) g.select(new Set())
    if (!dropped || cards.length > 1 || Math.abs(cards[0].x + cards[0].w / 2 - point.x) > 80) {
      const all = scene.nodes.concat(cards)
      requestAnimationFrame(() => {
        if (surface.current) fit(all.length <= 12 ? all : cards)
      })
    }
  }
  useLayoutEffect(() => {
    links.canvas.current = {
      capture: () => find.origin.current ?? view.snapshot(),
      undo: g.captureUndo,
      visible: view.visible,
      insert: (block, at) => {
        const point = at ?? center()
        choose('select')
        view.reset()
        g.add([{ ...block, x: round(point.x - block.w / 2), y: round(point.y - block.h / 2) }])
      },
      finish: async () => {
        g.finish()
        await placing.current
      },
    }
    return () => {
      links.canvas.current = null
    }
  })
  useEffect(() => {
    const arrival = links.arrival
    if (!ready || !arrival || s.targetItem) return
    const origin = document.activeElement
    let id: string | undefined
    choose('select')
    if (arrival.position) {
      view.restore(arrival.position, true)
      id = arrival.position.selection.values().next().value
    } else {
      view.reset()
      const target = arrival.node && nodes.find((b) => b.id === arrival.node)
      g.select(new Set(target ? [target.id] : []))
      fit(target ? [target] : nodes, true)
      id = target ? target.id : undefined
    }
    // A tab switch keeps focus in the strip for repeated keyboard navigation.
    if (arrival.tab) return
    // Pin after restore/fit: they begin their own camera request. A newer
    // command or focus change must also invalidate this deferred arrival.
    const request = requests.begin()
    let active = true
    let frame: number | undefined
    const current = () =>
      active &&
      requests.current(request) &&
      (!arrival.focus || arrival.focus.current()) &&
      (document.activeElement === origin ||
        (document.activeElement === document.body &&
          origin instanceof HTMLElement &&
          (!origin.isConnected || origin.matches(':disabled') || !origin.getClientRects().length)))
    const focus = () => {
      if (current()) frame = focusCanvas(id, undefined, current)
    }
    // The outgoing dialog owns its close autofocus even after unmount. Only
    // schedule the arrival once that exact dialog has handed focus over.
    if (arrival.focus) void arrival.focus.closed.then(focus)
    else focus()
    return () => {
      active = false
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [ready, links.arrival])
  useEffect(() => {
    if (!ready || !shelf.queued?.length) return
    // Leave the batch in its board's queue if navigation interrupts measurement.
    const finished = insert(shelf.queued, shelf.queuedPoint && flow.screenToFlowPosition(shelf.queuedPoint))
    void Promise.resolve(finished).then(() => {
      if (surface.current) shelf.consume()
    })
  }, [shelf.queued, ready])
  useEffect(() => {
    if (!ready || !s.targetItem || doc.file.id !== shelf.activeBoard) return
    const node = g.current.current.nodes.find((n) => n.data.block.item === s.targetItem)
    if (node) {
      view.reset()
      g.select(new Set([node.id]))
      fit([node.data.block])
    }
    s.target(0)
  }, [ready, s.targetItem, doc, shelf.activeBoard])
  // Read the latest projection on open without rerendering every card
  // whenever the camera, selection or Focus changes.
  const currentView = useRef({ view, items })
  currentView.current = { view, items }
  // Memoized blocks also render localized button labels and placeholders.
  const locale = language()
  const ctx = useMemo(
    () => ({
      items,
      marking: view.marking,
      api: s.api,
      tool,
      editing: g.editing,
      connecting,
      open: (id: number, node: string) => {
        if (!surface.current || s.activeBoardDocument.current !== doc) return
        const current = currentView.current
        const item = current.items.get(id)
        if (!item || item.trashed) {
          toast(item ? tr('Материал в корзине') : tr('Материал удалён'))
          return
        }
        const board = boardCardSequence(doc.key, current.view, current.items, g.selection(), node)
        if (board?.blocks.get(id) !== node) return
        show({
          type: 'detail',
          id,
          anchor: anchor(node),
          board,
          focusOrigin: boardCardOrigin(surface.current, node),
        })
      },
      write: g.write,
      finish: g.finish,
    }),
    [items, s.api, view.marking, tool, g.editing, connecting, show, g.write, g.finish, locale]
  )
  function link(from: string, to: string, start?: string | null, end?: string | null, old?: Wire) {
    if (from === to || (view.area && (!view.area.nodes.has(from) || !view.area.nodes.has(to)))) return
    const scene = pack(g.current.current)
    const a = scene.nodes.find((n) => n.id === from),
      b = scene.nodes.find((n) => n.id === to)
    if (!a || !b || a.kind === 'ink' || b.kind === 'ink') return
    const [left, right] = sides(a, b)
    const wire = {
      id: uid(),
      tone: pen,
      ...old,
      from,
      to,
      start: (start || left) as Side,
      end: (end || right) as Side,
    }
    const duplicate = scene.edges.find(
      (w) =>
        w.id !== old?.id && w.from === from && w.to === to && w.start === wire.start && w.end === wire.end
    )
    choose('select')
    if (duplicate) {
      g.select(new Set([duplicate.id]))
      return
    }
    g.changeWire(wire)
  }
  function connectPair(c: Connection, old?: Wire) {
    if (!canceled.current) link(c.source, c.target, c.sourceHandle, c.targetHandle, old)
  }
  function zoomBy(n: number) {
    const target = requests.zoom(n, flow.getZoom(), minZoom, maxZoom)
    const request = requests.begin(target)
    void flow.zoomTo(target, { duration: motion() }).then(() => requests.finish(request))
  }
  function selectAll() {
    if (view.area) {
      g.select(new Set([...view.area.nodes, ...view.area.edges]))
      return
    }
    const { nodes, edges } = g.current.current
    g.select(new Set([...nodes, ...edges].map((n) => n.id)))
  }
  function selectionMenu(e: React.MouseEvent, id?: string) {
    if (blocked || label || isEditable(e.target)) return
    const selected = g.selection()
    const ids = id && !selected.has(id) ? new Set([id]) : selected
    if (!ids.size) return
    choose('select')
    if (ids !== selected) g.select(ids)
    offerContext(
      e.nativeEvent,
      selectionActions(commands, ids, {
        ctx,
        view: [...viewActions(view, ids), ...extras(ids)],
        detach: links.detach,
        share: (item, node) => cardShareActions(s, items.get(item)!, anchor(node), shortcutLabel('markdown')),
        caption,
        background: () => showBackground(true),
        source: (url) => void s.run(() => openLink(url)),
        connect: (start) => {
          choose('connect')
          connect(start)
        },
        fit: () => fit(pack(g.current.current).nodes.filter((node) => ids.has(node.id))),
      })
    )
  }
  function canvasMenu(e: React.MouseEvent | MouseEvent, atCenter = false) {
    if (blocked || label || isEditable(e.target)) return
    const at =
      !atCenter && (e.clientX || e.clientY)
        ? flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: snap })
        : center()
    if (g.selection().size) g.select(new Set())
    // Keep the drawing surface mounted while its context menu is open.
    const pickHere = () => {
      choose('select')
      toggle(at)
    }
    const pointer = tool === 'pan' ? 'select' : 'pan'
    offerContext(
      'nativeEvent' in e ? e.nativeEvent : e,
      canvasActions(g, {
        picker: s.lib.items.some((i) => !i.trashed) ? pickHere : null,
        capture: () => show({ type: 'add' }),
        find: openFind,
        link: links.enabled ? () => links.pick(at) : undefined,
        add: (kind) => add(makeBlock(kind, at, kind === 'text' ? pen : fill)),
        selectAll: () => {
          choose('select')
          selectAll()
        },
        fit: fitVisible,
        pointer: {
          name: toolNames[pointer],
          icon: icons[pointer],
          shortcut: shortcutLabel(pointer),
          on: () => choose(pointer),
        },
      })
    )
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (blocked || label || e.isComposing || e.keyCode === 229 || e.defaultPrevented || openOverlay())
        return
      if (find.active) {
        if (e.key === 'Escape' && !e.repeat) {
          e.preventDefault()
          find.cancel()
        }
        return
      }
      if (isEditable(e.target) || g.editing) return
      if (selectionStore.getState().userSelectionRect) {
        // Keep the initiating tool until pointerup, even if Space is pressed mid-drag.
        if (e.key === 'Escape' && !e.repeat) cancelBox()
        if (e.key === 'Escape' || e.code === 'Space') e.preventDefault()
        return
      }
      const action = resolveShortcut(e)
      if (
        !action &&
        (e.key === 'Enter' || e.key === 'F2') &&
        e.target instanceof Element &&
        e.target.closest('.outside-focus')
      ) {
        e.preventDefault()
        return
      }
      if (e.key === 'Escape') {
        if (e.repeat) return
        if (cancelWire() || picker || connecting || tool !== 'select') choose('select')
        else if (view.focused) view.stop()
        else if (view.direction) view.setDirection()
        else g.select(new Set())
        e.preventDefault()
        return
      }
      if (picker) return
      if (action) {
        if (action === 'boardFind') openFind()
        else if (action === 'boardDirections' && s.lib.tags) directions.open()
        else if (action === 'boardBack' && links.back) links.back()
        else if ((action === 'previousNeighbor' || action === 'nextNeighbor') && tool === 'select') {
          if (!neighbors.go(action)) return
        } else if (action === 'tags' && s.lib.tags) {
          const ids = materialIds(g.selection())
          if (!ids.length) return
          show({ type: 'tags', ids })
        } else if (action === 'markdown') {
          const ids = materialIds(g.selection())
          if (!ids.length) return
          void copyMarkdown(ids.map((id) => items.get(id)!))
        } else if (action === 'redo' || action === 'undo') g.history(action === 'redo')
        else if (action === 'duplicate') commands.clone()
        else if (action === 'save') void doc.flush()
        else if (action === 'selectAll') selectAll()
        else if (action === 'remove') g.remove()
        else if (action === 'boardFocus') {
          if (view.focused) view.stop()
          else {
            const ids = g.selection()
            if (!ids.size) return
            view.start(ids)
          }
        } else if (action === 'boardFocusToggle' && view.area) {
          view.update({ hide: !view.options.hide })
        } else if (action === 'markDone') {
          const progress = view.completion(g.selection())
          if (!progress) return
          progress.toggle()
        } else if (action === 'fit') fitVisible()
        else if (action === 'resetZoom') zoomBy(0)
        else if (action === 'zoomIn' || action === 'zoomOut') zoomBy(action === 'zoomIn' ? 1 : -1)
        else if (action === 'picker') togglePicker()
        else if (Object.hasOwn(icons, action)) choose(action as Tool)
        else return
        e.preventDefault()
        return
      }
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
      // Space can start a pan after a toolbar click. Keep empty-board buttons
      // mounted until keyup so a tap can activate them.
      const control = e.target instanceof Element && e.target.closest('button,a[href],[role=button]')
      if (e.code === 'Space') {
        if (control && (noContent || !surface.current?.contains(control))) return
        if (!control) e.preventDefault()
        hold(true)
        return
      }
      if (e.key === 'Enter' && control) return
      if (e.key === 'Enter' || e.key === 'F2') {
        const target =
          e.target instanceof Element &&
          e.target.matches('.react-flow__node,.react-flow__edge') &&
          e.target.getAttribute('data-id')
        const first = g.current.current.nodes.find((n) => (target ? n.id === target : n.selected))?.data.block
        const edge = g.current.current.edges.find((w) => (target ? w.id === target : w.selected))
        if (first?.link && e.key === 'Enter') links.open(first.link)
        else if (first?.item) ctx.open(first.item, first.id)
        else if (first && first.kind !== 'ink') g.edit(first.id)
        else if (edge) caption(edge.data?.wire)
        else return
        e.preventDefault()
        return
      }
    }
    const reset = () => {
      spaceNode.current = null
      spaceHeld.current = false
      hold(false)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const node = spaceNode.current
      reset()
      if (
        canFollow &&
        !openOverlay() &&
        node?.dataset.id &&
        node === document.activeElement &&
        e.target === node &&
        unmodified(e) &&
        !e.isComposing &&
        e.keyCode !== 229
      )
        view.follow(node.dataset.id)
    }
    const blur = () => {
      cancelWire()
      cancelBox()
      reset()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  })
  function outsideTravel(e: React.PointerEvent) {
    const press = outsidePress.current
    if (press && (press.pointer !== e.pointerId || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 3))
      dragged.current = true
  }
  function outsideControl(e: React.MouseEvent, id: string) {
    // Inert descendants deliberately retarget pointer events to the wrapper.
    // Their old control hit areas must not become accidental navigation targets.
    const node = surface.current?.querySelector('.focus-target[data-id="' + CSS.escape(id) + '"]')
    const controls = node?.querySelectorAll('.nodrag,.port,button,a[href],input,textarea,[role=button]')
    return [...(controls ?? [])].some((control) => {
      const r = control.getBoundingClientRect()
      return (
        r.width > 0 &&
        r.height > 0 &&
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= r.top &&
        e.clientY <= r.bottom
      )
    })
  }
  return (
    <div
      ref={surface}
      className={
        'work-area tool-' +
        (hand ? 'pan' : tool) +
        (!large ? ' board-motion' : '') +
        (find.active ? ' finding' : '')
      }
      onPointerDownCapture={(e) => {
        if (e.isPrimary && e.button === 0) beforeBox.current = selected
        if (!(e.target instanceof Element) || !e.target.closest('.react-flow__node'))
          outsideClick.current = ''
        dragged.current = !e.isPrimary || !unmodified(e) || e.button !== 0
        const target = e.target instanceof Element ? e.target.closest<HTMLElement>('.focus-target') : null
        outsidePress.current = target?.dataset.id
          ? { id: target.dataset.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, released: false }
          : null
      }}
      onPointerMoveCapture={outsideTravel}
      onPointerUpCapture={(e) => {
        outsideTravel(e)
        if (outsidePress.current?.pointer === e.pointerId) outsidePress.current.released = true
      }}
      onPointerLeave={() => {
        // Touch ends with pointerout before its compatibility click. Only
        // leaving during the press cancels an otherwise stationary activation.
        if (outsidePress.current && !outsidePress.current.released) dragged.current = true
      }}
      onPointerCancelCapture={() => {
        cancelBox()
        dragged.current = true
        outsidePress.current = null
        spaceNode.current = null
      }}
      onKeyDownCapture={(e) => {
        // Track toolbar presses too, without consuming native button activation.
        if (
          e.code === 'Space' &&
          !isEditable(e.target) &&
          !e.nativeEvent.isComposing &&
          e.nativeEvent.keyCode !== 229 &&
          unmodified(e)
        )
          spaceHeld.current = true
      }}
      onKeyDown={(e) => {
        // Follow on release unless the user moved the camera.
        if (
          canFollow &&
          !openOverlay() &&
          e.code === 'Space' &&
          !e.repeat &&
          !e.defaultPrevented &&
          !e.nativeEvent.isComposing &&
          e.nativeEvent.keyCode !== 229 &&
          unmodified(e) &&
          e.target instanceof HTMLElement &&
          e.target.matches('.react-flow__node')
        )
          spaceNode.current = e.target
      }}
      onLoadCapture={(e) => {
        const image = e.target
        if (!(image instanceof HTMLImageElement) || !image.classList.contains('remote')) return
        image.style.setProperty('--image-ratio', String(image.naturalWidth / image.naturalHeight))
        if (image.naturalWidth >= 780 || image.naturalHeight >= 620) updateImages()
      }}
      onDragOver={(e) => {
        if (dragKind(e.dataTransfer) !== 'board') return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(e) => {
        const ids = dragIds(e.dataTransfer, 'board')
        if (!ids.length) return
        e.preventDefault()
        e.stopPropagation()
        const pt = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        insert(ids, pt)
      }}
    >
      <DirectionContext.Provider value={directions.badges}>
        <Context.Provider value={ctx}>
          <ReactFlow<CardNode, LinkEdge>
            id="polka-canvas"
            tabIndex={0}
            aria-label={tr('Доска')}
            inert={find.active}
            nodes={flowNodes}
            onlyRenderVisibleElements={large}
            edges={find.graph.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={g.onNodesChange}
            onEdgesChange={g.onEdgesChange}
            defaultViewport={initial}
            minZoom={minZoom}
            maxZoom={maxZoom}
            onInit={() => {
              start(true)
              if (
                !s.targetItem &&
                !links.arrival &&
                (!initial || initial.zoom < minZoom) &&
                doc.file.scene.nodes.length
              )
                requestAnimationFrame(() => {
                  if (surface.current && !find.origin.current) fit(undefined, true)
                })
            }}
            onMoveStart={(event) => {
              if (event) manual()
            }}
            onMove={(event, v) => {
              // The automatic fit on entry can still be animating when Space is pressed.
              if (event) manual()
              setZoom(v.zoom)
            }}
            onMoveEnd={() => {
              // Scroll-end notifications can arrive after another gesture or a fit.
              updateImages()
              if (
                !view.original.current &&
                !view.directionOriginal.current &&
                !find.origin.current &&
                doc.file.id
              )
                localStorage.setItem(viewportKey + doc.file.id, JSON.stringify(flow.getViewport()))
            }}
            onConnectStart={() => {
              canceled.current = false
            }}
            onConnect={(c) => connectPair(c)}
            onReconnectStart={(_, edge) => {
              reconnect.current = edge.data?.wire
            }}
            onReconnect={(edge, c) => connectPair(c, edge.data?.wire)}
            onConnectEnd={(event, state) => {
              const old = reconnect.current
              reconnect.current = undefined
              const skip = canceled.current
              canceled.current = false
              if (skip || state.isValid || !state.fromNode || !state.fromHandle) return
              const point = 'changedTouches' in event ? event.changedTouches[0] : event
              if (!point) return
              const fixed = state.fromNode.id
              const port = nearestPort({ x: point.clientX, y: point.clientY }, fixed)
              if (!port) return
              if (state.fromHandle.type === 'target')
                link(port.id, fixed, port.side, state.fromHandle.id, old)
              else link(fixed, port.id, state.fromHandle.id, port.side, old)
            }}
            connectionMode={ConnectionMode.Loose}
            connectionLineComponent={ConnectionPreview}
            connectionLineStyle={{ stroke: 'var(--bright)', strokeWidth: 2 }}
            isValidConnection={(c) =>
              c.source !== c.target &&
              (!view.area || (view.area.nodes.has(c.source) && view.area.nodes.has(c.target)))
            }
            nodeDragThreshold={3}
            onNodeDragStart={() => {
              // A short drag inside one snap cell can still produce a click.
              dragged.current = true
            }}
            nodesDraggable={selecting}
            nodesConnectable={selecting || (!hand && tool === 'connect')}
            elementsSelectable={selecting}
            elevateEdgesOnSelect={false}
            // Mouse button lists preserve touch panning. Keep Space in one
            // handler so it also disables block dragging under the pointer.
            panOnDrag={selecting ? middleButton : hand || tool === 'connect'}
            panActivationKeyCode={null}
            selectionOnDrag={selecting}
            autoPanOnSelection={false}
            paneDragThreshold={3}
            selectionKeyCode={selecting ? 'Shift' : null}
            multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
            selectionMode={SelectionMode.Partial}
            deleteKeyCode={null}
            snapToGrid={snap}
            snapGrid={[20, 20]}
            zoomOnDoubleClick={false}
            autoPanOnNodeFocus={false}
            panOnScroll
            panOnScrollSpeed={1}
            zoomOnPinch
            onPaneClick={() => {
              if (picker) toggle(false)
              if (connecting) connect('')
            }}
            onClick={(e) => {
              // With selectionOnDrag, onPaneClick gets a mouse pointerup
              // without a click count. Touch taps only emit this click.
              if (!selecting || !(e.target instanceof Element) || !e.target.matches('.react-flow__pane'))
                return
              if (picker) toggle(false)
              if (selected.size) g.select(new Set())
              if (e.detail === 2) {
                add(makeBlock('note', flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), fill))
              }
            }}
            onNodeClick={(e, n) => {
              if (n.data.outside) {
                outsideClick.current = ''
                if (
                  n.className?.includes('focus-target') &&
                  canFollow &&
                  !hand &&
                  !spaceHeld.current &&
                  !openOverlay() &&
                  outsidePress.current?.id === n.id &&
                  !dragged.current &&
                  e.button === 0 &&
                  e.detail <= 1 &&
                  unmodified(e) &&
                  !outsideControl(e, n.id)
                ) {
                  outsideClick.current = n.id
                  view.follow(n.id)
                }
                outsidePress.current = null
                return
              }
              if (e.detail <= 1 || outsideClick.current !== n.id) outsideClick.current = ''
              if (tool === 'erase') {
                g.remove(new Set([n.id]))
                return
              }
              if (tool === 'connect' && n.data.block.kind !== 'ink') {
                if (!connecting || connecting === n.id) connect(connecting ? '' : n.id)
                else link(connecting, n.id)
              }
              if (
                canFollow &&
                !hand &&
                !spaceHeld.current &&
                !openOverlay() &&
                (!dragged.current || e.detail === 0) &&
                e.button === 0 &&
                e.detail <= 1 &&
                unmodified(e) &&
                e.target instanceof Element &&
                e.target.closest('.board-block') &&
                !e.target.closest('.nodrag')
              )
                view.follow(n.id)
            }}
            onNodeDoubleClick={(_, n) => {
              if (tool !== 'select' || n.data.outside || outsideClick.current === n.id) return
              const b = n.data.block
              if (b.link) links.open(b.link)
              else if (b.kind === 'card') {
                if (b.item) ctx.open(b.item, b.id)
              } else if (b.kind !== 'ink') g.edit(n.id)
            }}
            onEdgeClick={(_, w) => {
              if (tool === 'erase' && !w.data?.outside) g.remove(new Set([w.id]))
            }}
            onEdgeDoubleClick={(_, w) => caption(w.data!.wire)}
            onNodeContextMenu={(e, n) => {
              if (n.data.outside) e.preventDefault()
              else selectionMenu(e, n.id)
            }}
            onEdgeContextMenu={(e, w) => selectionMenu(e, w.id)}
            onSelectionContextMenu={(e) => selectionMenu(e)}
            onPaneContextMenu={canvasMenu}
            onContextMenu={(e) => {
              // A keyboard menu on the focused canvas targets the selection or the viewport centre.
              if (e.target !== e.currentTarget) return
              if (g.selection().size) selectionMenu(e)
              else canvasMenu(e, true)
            }}
            onError={(code, message) => {
              if (before.current === code) return
              before.current = code
              console.warn('Polka canvas', code, message)
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1.35} variant={BackgroundVariant.Dots} color="var(--board-dots)" />
          </ReactFlow>
        </Context.Provider>
      </DirectionContext.Provider>
      {directions.panels}
      {find.bar}
      {tool === 'erase' && !hand && !find.active && !blocked && (
        <EraseBox surface={surface} graph={find.graph} remove={g.remove} />
      )}
      {paint && !hand && (
        <Paint
          key={tool}
          tool={tool}
          add={add}
          tone={tone}
          weight={weight}
          snap={snap}
          onContextMenu={canvasMenu}
        />
      )}
      {noContent && (
        <div className="blank-board">
          <div className="blank-art" aria-hidden="true">
            {shelf.grid.slice(0, 2).map((i) => (
              <div key={i.id} className="mini-card">
                <Preview api={s.api} it={i} />
              </div>
            ))}
            {!shelf.grid.length && (
              <div className="mini-card mini-lines">
                <span />
                <span />
                <span />
              </div>
            )}
            <div className="mini-sticky">
              <PenArt />
            </div>
          </div>
          <h2>{tr('С чего начнём?')}</h2>
          <p>{tr('Разложи материалы, добавь мысли и свяжи их стрелками.')}</p>
          <div className="blank-buttons">
            {shelf.grid.length ? (
              <Button onClick={togglePicker}>
                <LayoutGrid />
                {tr('Выбрать с полки')}
              </Button>
            ) : (
              <Button onClick={() => show({ type: 'add' })}>
                <Plus />
                {tr('Добавить материал')}
              </Button>
            )}
            {shelf.grid.length > 1 ? (
              <Button variant="outline" onClick={() => insert(shelf.ids.slice(0, 6))}>
                {shelf.grid.length < 5
                  ? tr('Разложить {count} карточки', { count: shelf.grid.length })
                  : tr('Разложить {count} карточек', { count: Math.min(6, shelf.grid.length) })}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => add(makeBlock('note', center(), fill))}>
                {tr('Новый стикер')}
              </Button>
            )}
          </div>
          <small>{tr('{keys} для ссылки, текста или скриншота', { keys: cmdKey() + ' + V' })}</small>
        </div>
      )}
      <Tools
        {...{ view, tool, choose, tone, weight, penSize, zoom, zoomBy, caption, connecting }}
        backgroundOpen={backgroundOpen}
        showBackground={showBackground}
        g={commands}
        find={openFind}
        directions={directions.trigger}
        branches={neighbors.controls}
        extras={extras(selected)}
        link={links.enabled ? () => links.pick() : undefined}
        color={darkInk ? setPen : setFill}
        insert={!!picker}
        toggle={togglePicker}
        fit={fitVisible}
      />
      {picker && (
        <ShelfPicker
          {...{ s, shelf, placed }}
          add={(ids) => insert(ids, picker === true ? undefined : picker)}
          close={() => toggle(false)}
        />
      )}
      {label && (
        <Modal title={tr('Подписать связь')} close={() => caption(undefined)} width="sm:max-w-sm">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              g.changeWire({ ...label, text: label.text?.trim() })
              caption(undefined)
            }}
          >
            <Input
              autoFocus
              maxLength={100}
              aria-label={tr('Подпись связи')}
              placeholder={tr('Например, после этого')}
              value={label.text || ''}
              onChange={(e) => caption({ ...label, text: e.target.value })}
            />
            <Button type="submit">{tr('Готово')}</Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
function PenArt() {
  return (
    <svg viewBox="0 0 70 60" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2.8">
      <path d="M22 18Q40 10 54 19Q66 27 48 32Q28 39 15 30Q5 21 29 15" />
      <path d="M34 35Q33 49 48 46M42 42L49 46L44 51" />
    </svg>
  )
}
