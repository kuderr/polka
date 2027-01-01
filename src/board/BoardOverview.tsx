import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { ArrowUpRight, Check, Layers, LoaderCircle, Maximize2, Minus, Plus, Presentation } from 'lucide-react'
import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getViewportForBounds,
  useReactFlow,
  useUpdateNodeInternals,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { minZoom, maxZoom, useBoardGestures } from './useBoardGestures'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Api } from '../api'
import { tr } from '../i18n'
import { keepActiveFocus } from '../MenuItems'
import { IconButton, Modal, RemoteImage } from '../ui'
import type { Store } from '../useLibrary'
import type { BoardFile } from './document'
import { boardItems } from './images'
import type { BoardPosition } from './linkTypes'
import {
  emptyOverview,
  expandBoards,
  overviewBounds,
  overviewConnections,
  overviewLayout,
  overviewRoute,
  type Overview,
} from './overview'
import { inkPath, paintVariable, ports, type BoardLink, type Block, type Wire } from './scene'
import './overview.css'

type Props = {
  s: Store
  file: BoardFile
  position: BoardPosition
  open: (link: BoardLink) => void
  close: () => void
  onCloseAutoFocus?: (event: Event) => void
}
type Group = ReturnType<typeof overviewLayout>[number]
type MapNode = Node<
  {
    group: Group
    compact: boolean
    progress: boolean
    images: Map<number, string>
    api: Api
    open: Props['open']
  },
  'map'
>

const sides = { l: Position.Left, r: Position.Right, t: Position.Top, b: Position.Bottom }

function WirePath({ wire, nodes, arrow }: { wire: Wire; nodes: Map<string, Block>; arrow: string }) {
  const start = wire.start || 'r',
    end = wire.end || 'l'
  const a = ports(nodes.get(wire.from)!, start)
  const b = ports(nodes.get(wire.to)!, end)
  const [path, x, y] = getBezierPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: sides[start],
    targetX: b.x,
    targetY: b.y,
    targetPosition: sides[end],
  })
  return (
    <>
      <path
        d={path}
        fill="none"
        stroke={'var(' + paintVariable('wire', wire.tone) + ')'}
        strokeWidth={2.5}
        markerEnd={wire.plain ? undefined : 'url(#' + arrow + ')'}
        strokeDasharray={wire.dashed ? '7 6' : undefined}
      />
      {wire.text && (
        <text x={x} y={y} textAnchor="middle" dominantBaseline="middle">
          {wire.text}
        </text>
      )}
    </>
  )
}

const MapGroup = memo(function MapGroup({ data }: NodeProps<MapNode>) {
  const {
    group: { board, box },
    compact,
    images,
    api,
    open,
    progress,
  } = data
  const scene = board.scene
  const updateHandles = useUpdateNodeInternals()
  useEffect(() => updateHandles(String(board.id)), [board.id, compact, updateHandles])
  const nodes = useMemo(() => new Map(scene.nodes.map((b) => [b.id, b])), [scene])
  const arrow = 'overview-arrow-' + board.id
  return (
    <section className="overview-group" data-board={board.id}>
      <Handle
        id="forward-in"
        type="target"
        position={compact ? Position.Top : Position.Left}
        style={compact ? { left: '35%' } : { top: '35%' }}
        isConnectable={false}
      />
      <Handle
        id="forward-out"
        type="source"
        position={compact ? Position.Bottom : Position.Right}
        style={compact ? { left: '35%' } : { top: '35%' }}
        isConnectable={false}
      />
      <Handle
        id="back-in"
        type="target"
        position={compact ? Position.Bottom : Position.Right}
        style={compact ? { left: '65%' } : { top: '65%' }}
        isConnectable={false}
      />
      <Handle
        id="back-out"
        type="source"
        position={compact ? Position.Top : Position.Left}
        style={compact ? { left: '65%' } : { top: '65%' }}
        isConnectable={false}
      />
      <button
        className="overview-heading"
        onClick={() => open({ board: board.id })}
        aria-label={tr('Открыть ·') + ' ' + board.name}
      >
        <Layers />
        <span title={board.name}>{board.name}</span>
        <small>#{board.id}</small>
        <ArrowUpRight />
      </button>
      <div className="overview-sheet">
        <svg
          width={box.width}
          height={box.height}
          viewBox={[box.x, box.y, box.width, box.height].join(' ')}
          aria-hidden="true"
        >
          <defs>
            <marker id={arrow} orient="auto" markerWidth={8} markerHeight={8} refX={8} refY={4}>
              <path d="M0,0 L8,4 L0,8 Z" fill="var(--board-wire)" />
            </marker>
          </defs>
          {scene.edges.map((w) => (
            <WirePath key={w.id} wire={w} nodes={nodes} arrow={arrow} />
          ))}
        </svg>
        {scene.nodes.map((b) => {
          const style = {
            left: b.x - box.x,
            top: b.y - box.y,
            width: b.w,
            height: b.h,
            '--tint': 'var(' + paintVariable(b.kind, b.tone) + ')',
          } as CSSProperties
          const hash = b.item ? images.get(b.item) : undefined
          return (
            <button
              key={b.id}
              className="overview-block"
              data-kind={b.kind}
              data-node={b.id}
              style={style}
              aria-label={tr('Открыть ·') + ' ' + b.text}
              title={b.text}
              onClick={() => open(b.link ?? { board: board.id, node: b.id })}
            >
              {b.kind === 'ink' ? (
                <svg width={b.w} height={b.h} aria-hidden="true">
                  <path d={inkPath(b.points || [], b.weight || 4)} fill="var(--tint)" />
                </svg>
              ) : (
                <>
                  {hash && <RemoteImage hash={hash} api={api} />}
                  <span>
                    {b.link && <Presentation />}
                    {b.text}
                  </span>
                  {progress && b.done && <Check className="overview-done" aria-label={tr('Готово')} />}
                </>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
})
const nodeTypes = { map: MapGroup }

function Expanded({
  s,
  open,
  position,
  overview,
}: Pick<Props, 's' | 'open' | 'position'> & { overview: Overview }) {
  const flow = useReactFlow<MapNode>()
  const stage = useRef<HTMLDivElement>(null)
  useBoardGestures(stage, manual)
  const pointerFocus = useRef(false)
  const touched = useRef(false)
  const [fitted, setFitted] = useState('')
  const [portrait] = useState(() => matchMedia('(max-aspect-ratio: 4/5)'))
  const [compact, stack] = useState(portrait.matches)
  useEffect(() => {
    const change = () => {
      touched.current = false
      stack(portrait.matches)
    }
    portrait.addEventListener('change', change)
    return () => portrait.removeEventListener('change', change)
  }, [portrait])
  const [ready, start] = useState(false)
  const { maps, loading, limited, missing, total, done } = overview
  const connections = useMemo(() => overviewConnections(maps), [maps])
  const linkEntries = useMemo(
    () => connections.flatMap((pair) => pair.nodes.map((node) => ({ ...pair, node }))),
    [connections]
  )
  const [listOpen, toggleList] = useState(false)
  const [linkLimit, showLinks] = useState(60)
  const { nodes, edges } = useMemo(() => {
    const groups = overviewLayout(maps, compact)
    const images = new Map<number, string>()
    // Bound image observers and decoded thumbnails independently of scene data.
    for (const item of boardItems(
      maps.flatMap((m) => m.scene.nodes),
      s.lib.items
    ).values()) {
      if (item.cover && !item.trashed) images.set(item.id, item.cover)
      if (images.size >= 24) break
    }
    const placed = new Map(groups.map((group) => [group.board.id, group]))
    const edges: Edge[] = connections.map(({ id, source, target }) => {
      const from = placed.get(source.id)!,
        to = placed.get(target.id)!
      return {
        id,
        source: String(source.id),
        target: String(target.id),
        ...overviewRoute(from, to, compact),
        style: { stroke: 'var(--muted-foreground)', strokeWidth: 3 },
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--muted-foreground)' },
        ariaLabel: source.name + ' → ' + target.name,
      }
    })
    const nodes: MapNode[] = groups.map((group) => {
      const { board, x, y, width, height } = group
      const source = String(board.id)
      return {
        id: source,
        type: 'map',
        position: { x, y },
        width,
        height,
        data: { group, compact, progress: position.options.progress, images, api: s.api, open },
      }
    })
    return { nodes, edges }
  }, [maps, connections, s.lib.items, s.api, open, position.options.progress, compact])
  // Keep the overview legible when several boards fit on a small screen.
  // Change text at the end of a camera move, without re-rendering every block.
  function labels(zoom: number) {
    const scale = Math.max(1, Math.min(1.5, 0.58 / zoom))
    stage.current?.style.setProperty('--overview-label-scale', String(scale))
  }
  function fit(id = '') {
    const area = stage.current
    const targets = id ? nodes.filter((node) => node.id === id) : nodes
    if (!area || !targets.length) return
    touched.current = !!id
    setFitted(id)
    // The overview is controlled and read-only. Fit its known geometry directly;
    // queued fitView calls can otherwise wait for a node change that never comes.
    void flow.setViewport(
      getViewportForBounds(
        overviewBounds(
          targets.map((node) => node.data.group),
          compact
        ),
        area.clientWidth,
        area.clientHeight,
        0.001,
        1.15,
        id ? '5%' : '3%'
      )
    )
  }
  function manual() {
    touched.current = true
    setFitted('')
  }
  useEffect(() => {
    if (!ready || touched.current || !nodes.length) return
    const frame = requestAnimationFrame(() => {
      if (!touched.current) fit()
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, nodes])
  return (
    <>
      <div
        ref={stage}
        className="overview-stage board-frame"
        onPointerDownCapture={(event) => {
          if (!(event.target instanceof Element)) return
          const button = event.target.closest<HTMLButtonElement>('.overview-group button')
          if (!button) return
          // Focus in place before the native pointer default. Revealing a clipped
          // button here would move it away before pointerup and lose the click.
          pointerFocus.current = true
          try {
            button.focus({ preventScroll: true })
          } finally {
            pointerFocus.current = false
          }
        }}
        onFocusCapture={(event) => {
          if (pointerFocus.current) return
          const button = event.target
          if (!(button instanceof HTMLButtonElement) || !button.closest('.overview-group')) return
          const area = event.currentTarget.getBoundingClientRect()
          const target = button.getBoundingClientRect()
          if (
            target.left >= area.left &&
            target.right <= area.right &&
            target.top >= area.top &&
            target.bottom <= area.bottom
          )
            return
          // A board can exceed the viewport even at minimum zoom. Reveal the
          // focused control itself, not the entire board containing it.
          const from = flow.screenToFlowPosition({ x: target.left, y: target.top }, { snapToGrid: false })
          const to = flow.screenToFlowPosition({ x: target.right, y: target.bottom }, { snapToGrid: false })
          manual()
          void flow.setViewport(
            getViewportForBounds(
              { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y },
              event.currentTarget.clientWidth,
              event.currentTarget.clientHeight,
              0.001,
              1.15,
              '5%'
            )
          )
        }}
      >
        <ReactFlow<MapNode>
          id="polka-overview"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          minZoom={minZoom}
          maxZoom={maxZoom}
          panOnScroll
          panOnScrollSpeed={1}
          onInit={(instance) => {
            labels(instance.getZoom())
            start(true)
          }}
          onMoveStart={(event) => {
            if (event) manual()
          }}
          onMoveEnd={() => labels(flow.getZoom())}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          panActivationKeyCode={null}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} color="var(--board-dots)" />
        </ReactFlow>
      </div>
      <div className="overview-footer">
        <div role="status" className="overview-status">
          {loading && <LoaderCircle className="animate-spin" />}
          <span>
            {tr('Доски')} · {maps.length}
          </span>
          {position.options.progress && !!total && (
            <span>{tr('Готово {done} из {total}', { done, total })}</span>
          )}
          {!!missing && <span>{tr('Недоступно досок · {count}', { count: missing })}</span>}
          {limited && <span>{tr('Показана часть карты')}</span>}
        </div>
        <div className="overview-controls">
          <Select value={fitted} onValueChange={fit}>
            <SelectTrigger aria-label={tr('Доски')}>
              <SelectValue placeholder={tr('Вместить доску')} />
            </SelectTrigger>
            <SelectContent className="overview-choices" onCloseAutoFocus={keepActiveFocus}>
              {maps.map((m) => (
                <SelectItem key={m.id} value={String(m.id)}>
                  {m.name} · #{m.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <IconButton
            label={tr('Уменьшить')}
            onClick={() => {
              manual()
              void flow.zoomOut()
            }}
          >
            <Minus />
          </IconButton>
          <IconButton
            label={tr('Увеличить')}
            onClick={() => {
              manual()
              void flow.zoomIn()
            }}
          >
            <Plus />
          </IconButton>
          <IconButton label={tr('Общая карта')} onClick={() => fit()}>
            <Maximize2 />
          </IconButton>
        </div>
        {!!linkEntries.length && (
          <details
            className="overview-links"
            open={listOpen}
            onToggle={(event) => toggleList(event.currentTarget.open)}
          >
            <summary>
              {tr('Связи между досками')} · {linkEntries.length}
            </summary>
            {listOpen && (
              <ul>
                {linkEntries.slice(0, linkLimit).map(({ source, target, node }) => (
                  <li key={source.id + '.' + node.id}>
                    <button type="button" onClick={() => open({ board: source.id, node: node.id })}>
                      <span>
                        {source.name} · #{source.id} / {node.id}
                      </span>
                      <span aria-hidden="true">→</span>
                      <span>
                        {target.name} · #{target.id}
                        {node.link?.node ? ' / ' + node.link.node : ''}
                      </span>
                    </button>
                  </li>
                ))}
                {linkLimit < linkEntries.length && (
                  <li>
                    <button type="button" onClick={() => showLinks(linkLimit + 60)}>
                      {tr('Показать ещё')}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </details>
        )}
      </div>
    </>
  )
}

export default function BoardOverview({ s, file, position, open, close, onCloseAutoFocus }: Props) {
  const [overview, set] = useState<Overview>(emptyOverview)
  useEffect(() => {
    const controller = new AbortController()
    let frame = 0
    async function read() {
      const feed = expandBoards(
        file,
        s.lib,
        position,
        (id, signal) => s.api.rpc('board', { id }, signal),
        controller.signal
      )
      // Many local reads can finish in one frame. Mount the new maps before
      // React Flow measures them, outside its ResizeObserver callback.
      let next = emptyOverview
      for await (const state of feed) {
        if (controller.signal.aborted) return
        next = state
        if (!frame)
          frame = requestAnimationFrame(() => {
            frame = 0
            flushSync(() => set(next))
          })
      }
    }
    void read()
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [file.id, file.scene, s.lib, s.api, position])
  return (
    <Modal
      title={tr('Общая карта') + ' · ' + tr('Только чтение')}
      width="board-overview"
      close={close}
      onCloseAutoFocus={onCloseAutoFocus ?? keepActiveFocus}
    >
      <ReactFlowProvider>
        <Expanded
          {...{ s, position, overview }}
          open={(link) => (link.board === file.id && !link.node ? close() : open(link))}
        />
      </ReactFlowProvider>
    </Modal>
  )
}
