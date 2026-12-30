import { language, tr } from '../i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, Plus } from 'lucide-react'
import {
  ReactFlow,
  useReactFlow,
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
import { Modal, Preview } from '../ui'
import { openLink } from '../api'
import { offerContext } from '../ContextActions'
import { reduced } from '../Motion'
import { Context, nodeTypes, edgeTypes, type CardNode, type LinkEdge, pack } from './Flow'
import { useGraph } from './useGraph'
import { Tools, ShelfPicker, icons } from './Tools'
import { canvasActions, selectionActions } from './actions'
import { resolveShortcut } from '../shortcuts.ts'
import { dragKind, dragIds } from '../drag'
import { Paint } from './Paint'
import type { BoardProps } from './Board'
import type { BoardDocument } from './document'
import {
  bounds,
  makeCards,
  makeBlock,
  isShape,
  sides,
  uid,
  type Block,
  type Point,
  type Side,
  type Tool,
  type Tone,
  type Wire,
} from './scene'

type Props = BoardProps & { doc: BoardDocument; snap: boolean }
const motion = () => (reduced() ? 0 : 225)
const minZoom = 0.04
const maxZoom = 3.5
function camera(key: string): Viewport | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    if (v && isFinite(v.x) && isFinite(v.y) && v.zoom >= minZoom && v.zoom <= maxZoom) return v
  } catch {
    /* use fit-to-content */
  }
}
export function Canvas({ s, shelf, doc, show, blocked, snap }: Props) {
  const g = useGraph(doc)
  const flow = useReactFlow<CardNode, LinkEdge>()
  const surface = useRef<HTMLDivElement>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [picker, toggle] = useState<boolean | Point>(false)
  const [connecting, connect] = useState('')
  const [label, caption] = useState<Wire>()
  const [fill, setFill] = useState<Tone>('yellow'),
    [pen, setPen] = useState<Tone>('ink')
  const [weight, penSize] = useState(6)
  const [ready, start] = useState(false)
  const [viewportKey] = useState(() => 'polka.camera.' + s.lib.identity + '.')
  const [initial] = useState(() => camera(viewportKey + doc.file.id))
  const [zoom, setZoom] = useState(initial?.zoom || 1)
  const [space, hold] = useState(false)
  const items = useMemo(() => new Map(s.lib.items.map((i) => [i.id, i])), [s.lib.items])
  const placed = useMemo(
    () => new Set(g.graph.nodes.filter((n) => n.data.block.kind === 'card').map((n) => n.data.block.item!)),
    [g.graph.nodes]
  )
  const paint = tool === 'ink' || tool === 'note' || tool === 'text' || isShape(tool)
  const darkInk = tool === 'ink' || tool === 'text' || tool === 'connect'
  const tone = darkInk ? pen : fill
  const hand = space || tool === 'pan'
  const noContent = !g.graph.nodes.length && tool === 'select' && !picker && !shelf.queued?.length && !space
  const before = useRef<string>('')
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
  function fit(nodes = pack(g.current.current).nodes) {
    if (!nodes.length || !surface.current) return
    const box = bounds(nodes, 52)
    const area = surface.current!.getBoundingClientRect()
    const scale = Math.min(
      1.05,
      Math.max(minZoom, Math.min((area.width - 70) / box.width, (area.height - 94) / box.height))
    )
    void flow.setViewport(
      {
        x: area.width / 2 - (box.x + box.width / 2) * scale,
        y: area.height / 2 - (box.y + box.height / 2) * scale,
        zoom: scale,
      },
      { duration: motion() }
    )
  }
  function insert(ids: number[], where?: Point) {
    if (!surface.current) return
    const scene = pack(g.current.current)
    if (ids.length > 3000) {
      toast.error(tr('Выбери до 3000 карточек для одной доски'))
      shelf.consume()
      return
    }
    const valid = ids.filter((id) => items.has(id) && !items.get(id)?.trashed)
    if (!valid.length) return
    const cards = makeCards(scene, valid, where ?? center())
    choose('select')
    if (!cards.length) {
      const on = scene.nodes.filter((n) => n.item && valid.includes(n.item))
      g.select(new Set(on.map((b) => b.id)))
      fit(on)
      return
    }
    g.add(cards)
    if (cards.length > 1) g.select(new Set())
    if (!where || cards.length > 1 || Math.abs(cards[0].x + cards[0].w / 2 - where.x) > 80) {
      const all = scene.nodes.concat(cards)
      requestAnimationFrame(() => {
        if (surface.current) fit(all.length <= 12 ? all : cards)
      })
    }
  }
  useEffect(() => {
    if (!ready || !shelf.queued?.length) return
    insert(shelf.queued)
    shelf.consume()
  }, [shelf.queued, ready])
  useEffect(() => {
    if (!ready || !s.targetItem || doc.file.id !== shelf.activeBoard) return
    const node = g.current.current.nodes.find((n) => n.data.block.item === s.targetItem)
    if (node) {
      g.select(new Set([node.id]))
      fit([node.data.block])
    }
    s.target(0)
  }, [ready, s.targetItem, doc, shelf.activeBoard])
  // Memoized blocks also render localized button labels and placeholders.
  const locale = language()
  const ctx = useMemo(
    () => ({
      items,
      api: s.api,
      tool,
      editing: g.editing,
      connecting,
      open: (id: number) => {
        const item = items.get(id)
        if (!item || item.trashed) {
          toast(item ? tr('Материал в корзине') : tr('Материал удалён'))
          return
        }
        show({ type: 'detail', id })
      },
      write: g.write,
      finish: g.finish,
    }),
    [items, s.api, tool, g.editing, connecting, show, g.write, g.finish, locale]
  )
  function link(from: string, to: string, start?: string | null, end?: string | null, old?: Wire) {
    if (from === to) return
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
    link(c.source, c.target, c.sourceHandle, c.targetHandle, old)
  }
  function zoomBy(n: number) {
    const z = flow.getZoom()
    void flow.zoomTo(n ? z * (n > 0 ? 1.24 : 1 / 1.24) : 1, { duration: motion() })
  }
  function selectAll() {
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
      selectionActions(g, ids, {
        ctx,
        caption,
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
    offerContext(
      'nativeEvent' in e ? e.nativeEvent : e,
      canvasActions(g, {
        picker: s.lib.items.some((i) => !i.trashed) ? pickHere : null,
        capture: () => show({ type: 'add' }),
        add: (kind) => add(makeBlock(kind, at, kind === 'text' ? pen : fill)),
        selectAll: () => {
          choose('select')
          selectAll()
        },
        fit: () => fit(),
      })
    )
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        blocked ||
        label ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        document.querySelector(
          '[data-state="open"][role="menu"],[data-state="open"][role="dialog"],[data-state="open"][data-slot="popover-content"]'
        )
      )
        return
      if (e.key === 'Escape') {
        if (g.editing) return
        choose('select')
        g.select(new Set())
        return
      }
      if (isEditable(e.target) || g.editing) return
      const action = resolveShortcut(e)
      if (action) {
        if (action === 'redo' || action === 'undo') g.history(action === 'redo')
        else if (action === 'duplicate') g.clone()
        else if (action === 'save') void doc.flush()
        else if (action === 'selectAll') selectAll()
        else if (action === 'remove') g.remove()
        else if (action === 'fit') fit()
        else if (action === 'resetZoom') zoomBy(0)
        else if (action === 'zoomIn' || action === 'zoomOut') zoomBy(action === 'zoomIn' ? 1 : -1)
        else if (action === 'picker') togglePicker()
        else if (Object.hasOwn(icons, action)) choose(action as Tool)
        else return
        e.preventDefault()
        return
      }
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
      // Enter and Space activate the focused control even with a block selected.
      if (
        (e.key === 'Enter' || e.code === 'Space') &&
        e.target instanceof Element &&
        e.target.closest('button,a[href],[role=button]')
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        hold(true)
        return
      }
      if (e.key === 'Enter' || e.key === 'F2') {
        const first = g.graph.nodes.find((n) => n.selected)?.data.block
        const edge = g.graph.edges.find((w) => w.selected)
        if (first?.item) ctx.open(first.item)
        else if (first && first.kind !== 'ink') g.edit(first.id)
        else if (edge) caption(edge.data?.wire)
        else return
        e.preventDefault()
        return
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') hold(false)
    }
    const reset = () => hold(false)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
    }
  })
  return (
    <div
      ref={surface}
      className={'work-area tool-' + (hand ? 'pan' : tool)}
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
      <Context.Provider value={ctx}>
        <ReactFlow<CardNode, LinkEdge>
          id="polka-canvas"
          tabIndex={0}
          aria-label={tr('Доска')}
          nodes={g.graph.nodes}
          edges={g.graph.edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={g.onNodesChange}
          onEdgesChange={g.onEdgesChange}
          defaultViewport={initial}
          minZoom={minZoom}
          maxZoom={maxZoom}
          onInit={() => {
            start(true)
            if (!s.targetItem && (!initial || initial.zoom < minZoom) && doc.file.scene.nodes.length)
              requestAnimationFrame(() => {
                if (surface.current) fit()
              })
          }}
          onMove={(_, v) => setZoom(v.zoom)}
          onMoveEnd={(_, v) => {
            if (doc.file.id) localStorage.setItem(viewportKey + doc.file.id, JSON.stringify(v))
          }}
          onConnect={(c) => connectPair(c)}
          onReconnect={(edge, c) => connectPair(c, edge.data?.wire)}
          connectionMode={ConnectionMode.Loose}
          connectionLineStyle={{ stroke: 'var(--bright)', strokeWidth: 2 }}
          isValidConnection={(c) => c.source !== c.target}
          nodeDragThreshold={3}
          nodesDraggable={tool === 'select' && !hand}
          nodesConnectable={!hand && (tool === 'select' || tool === 'connect')}
          elementsSelectable={!hand && tool === 'select'}
          elevateEdgesOnSelect={false}
          panOnDrag={hand || tool === 'select' || tool === 'connect'}
          panActivationKeyCode="Space"
          selectionKeyCode="Shift"
          multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
          selectionMode={SelectionMode.Partial}
          deleteKeyCode={null}
          snapToGrid={snap}
          snapGrid={[20, 20]}
          zoomOnDoubleClick={false}
          autoPanOnNodeFocus={false}
          zoomOnScroll
          zoomOnPinch
          onPaneClick={(e) => {
            if (picker) toggle(false)
            if (connecting) connect('')
            if (tool === 'select' && e.detail === 2 && !hand) {
              add(makeBlock('note', flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), fill))
            }
          }}
          onNodeClick={(_, n) => {
            if (tool === 'erase') {
              g.remove(new Set([n.id]))
              return
            }
            if (tool === 'connect' && n.data.block.kind !== 'ink') {
              if (!connecting || connecting === n.id) connect(connecting ? '' : n.id)
              else link(connecting, n.id)
            }
          }}
          onNodeDoubleClick={(_, n) => {
            if (tool !== 'select') return
            const b = n.data.block
            if (b.kind === 'card') {
              if (b.item) ctx.open(b.item)
            } else if (b.kind !== 'ink') g.edit(n.id)
          }}
          onEdgeClick={(_, w) => {
            if (tool === 'erase') g.remove(new Set([w.id]))
          }}
          onEdgeDoubleClick={(_, w) => caption(w.data!.wire)}
          onNodeContextMenu={(e, n) => selectionMenu(e, n.id)}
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
        {...{ g, tool, choose, tone, weight, penSize, zoom, zoomBy, caption, connecting }}
        color={darkInk ? setPen : setFill}
        insert={!!picker}
        toggle={togglePicker}
        fit={() => fit()}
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
