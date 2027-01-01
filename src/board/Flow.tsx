import { tr } from '../i18n.ts'
import { createContext, memo, useContext, useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { ArrowUpRight, Check, Circle, Trash2 } from 'lucide-react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  Position,
  NodeResizer,
  MarkerType,
  type EdgeProps,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react'
import type { BoardView } from './useBoardView'
import type { Api } from '../api'
import type { Item } from '../model'
import { matchesShortcut } from '../shortcuts.ts'
import { Preview } from '../ui'
import { boardCaption, imageBackground } from './images'
import { original } from './detail'
import { DirectionBadges } from './directions/DirectionBadges'
import { LinkCard } from './LinkCard'
import { IncomingBadge } from './BoardBacklinks'
import { inkPath, round, paintVariable, toneFor, type Block, type Scene, type Wire, type Tool } from './scene'

export type CardNode = Node<{ block: Block; outside?: boolean }, 'polka'>
export type LinkEdge = Edge<{ wire: Wire; outside?: boolean; match?: boolean }>
export type Graph = { nodes: CardNode[]; edges: LinkEdge[] }
export type CanvasContext = {
  marking: BoardView['marking']
  items: Map<number, Item>
  api: Api
  tool: Tool
  editing: string
  connecting: string
  open: (id: number, node?: string) => void
  write: (id: string, text: string) => void
  finish: () => void
}
export const Context = createContext<CanvasContext | null>(null)
export function nodeLabel(block: Block) {
  if (block.link) return tr('Ссылка на доску') + ' ' + block.link.board
  if (block.kind === 'card') return tr('Карточка') + ' ' + block.item
  if (block.kind === 'ink') return tr('Рисунок')
  return block.text || tr('Блок')
}
export function edgeLabel(wire?: Wire) {
  return wire?.text || tr('Связь')
}
export function nodeFor(block: Block, selected = false): CardNode {
  const { id, x, y, w, h, kind } = block
  return {
    id,
    type: 'polka',
    position: { x, y },
    width: w,
    height: h,
    data: { block },
    selected,
    connectable: kind !== 'ink',
    className: 'node-' + kind,
    ariaLabel: nodeLabel(block),
  }
}
export function edgeFor(wire: Wire, selected = false): LinkEdge {
  const stroke = 'var(' + paintVariable('wire', wire.tone) + ')'
  return {
    id: wire.id,
    type: 'polka',
    source: wire.from,
    target: wire.to,
    sourceHandle: wire.start || 'r',
    targetHandle: wire.end || 'l',
    data: { wire },
    selected,
    style: { stroke, strokeWidth: 2, strokeDasharray: wire.dashed ? '7 6' : 'none' },
    markerEnd: wire.plain
      ? undefined
      : { type: MarkerType.ArrowClosed, color: stroke, width: 17, height: 17 },
    interactionWidth: 22,
    reconnectable: true,
    ariaLabel: edgeLabel(wire),
  }
}
const ConnectionLine = memo(function ConnectionLine(props: EdgeProps<LinkEdge>) {
  const [path, x, y] = getBezierPath(props)
  const wire = props.data!.wire
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        style={props.style}
        interactionWidth={22}
      />
      {wire.text && (
        <EdgeLabelRenderer>
          <span
            className={
              'wire-text nodrag nopan' +
              (props.data?.outside ? ' outside-focus' : '') +
              (props.data?.match ? ' board-find-hit' : '')
            }
            data-wire={wire.id}
            style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}
          >
            {wire.text}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  )
})
export const edgeTypes = { polka: ConnectionLine }
export function fromScene(scene: Scene, selection = new Set<string>()): Graph {
  return {
    nodes: scene.nodes.map((n) => nodeFor(n, selection.has(n.id))),
    edges: scene.edges.map((w) => edgeFor(w, selection.has(w.id))),
  }
}
export function pack(graph: Graph): Scene {
  return {
    nodes: graph.nodes.map((n) => {
      const b = n.data.block
      const x = round(n.position.x),
        y = round(n.position.y),
        w = round(n.width || b.w),
        h = round(n.height || b.h)
      return b.x === x && b.y === y && b.w === w && b.h === h ? b : { ...b, x, y, w, h }
    }),
    edges: graph.edges.map((e) => e.data!.wire),
  }
}
const ports = [
  ['l', Position.Left],
  ['t', Position.Top],
  ['r', Position.Right],
  ['b', Position.Bottom],
] as const
// Give React Flow the four port centers before the first measurement so it
// can skip mounting offscreen blocks. Measured nodes use actual handle bounds.
const estimated = new WeakMap<CardNode, CardNode>()
export function withPorts(node: CardNode): CardNode {
  if (node.measured?.width && node.measured.height) return node
  let result = estimated.get(node)
  if (result) return result
  const w = node.width ?? node.data.block.w
  const h = node.height ?? node.data.block.h
  result = {
    ...node,
    handles:
      node.data.block.kind === 'ink'
        ? []
        : ports.map(([id, position]) => ({
            id,
            position,
            type: 'source' as const,
            width: 11,
            height: 11,
            x: (id === 'l' ? 0 : id === 'r' ? w : w / 2) - 5.5,
            y: (id === 't' ? 0 : id === 'b' ? h : h / 2) - 5.5,
          })),
  }
  estimated.set(node, result)
  return result
}
const Ink = memo(function Ink({ block, hit = false }: { block: Block; hit?: boolean }) {
  const path = useMemo(() => inkPath(block.points || [], block.weight || 4), [block.points, block.weight])
  return (
    <svg
      className={hit ? 'ink ink-hit' : 'ink'}
      aria-hidden={hit || undefined}
      viewBox={['0', '0', block.w, block.h].join(' ')}
      preserveAspectRatio="none"
      width="100%"
      height="100%"
    >
      {!hit && <path d={path} fill="currentColor" />}
      <path d={path} stroke="transparent" strokeWidth="12" fill="transparent" />
    </svg>
  )
})
function InlineText({ block }: { block: Block }) {
  const ctx = useContext(Context)!
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
    field.current?.select()
  }, [])
  return (
    <textarea
      className="board-editor nodrag nopan nowheel"
      autoFocus
      ref={field}
      aria-label={tr('Текст на доске')}
      value={block.text || ''}
      maxLength={15000}
      placeholder={block.kind === 'note' ? tr('Напиши заметку…') : tr('Текст')}
      onChange={(e) => ctx.write(block.id, e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={ctx.finish}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.repeat) return
        if (
          e.key === 'Escape' ||
          matchesShortcut(e.nativeEvent, 'save') ||
          (e.key === 'Enter' && block.kind === 'text' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)
        ) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}
const PolkaBlock = memo(function PolkaBlock({ id, data, selected }: NodeProps<CardNode>) {
  const ctx = useContext(Context)!
  const b = data.block,
    ink = b.kind === 'ink',
    card = b.kind === 'card',
    typing = ctx.editing === id
  const item = card ? ctx.items.get(b.item!) : undefined
  const caption = item && !item.trashed ? boardCaption(item) : undefined
  const done = ctx.marking?.isDone(b)
  const covered = !!(caption && item?.cover)
  const full = item && caption && original(item)
  const tone = toneFor(b.kind, b.tone)
  const background = caption?.photo ? imageBackground(b) : undefined
  const style = {
    '--paint': 'var(' + paintVariable(b.kind, tone) + ')',
    '--image-background': background,
    '--caption-height': background && caption!.height + 'px',
  } as CSSProperties
  const content = (
    <div
      className="board-node-content"
      inert={data.outside || undefined}
      aria-hidden={data.outside || undefined}
    >
      {selected && ctx.tool === 'select' && !typing && !ink && (
        <NodeResizer
          keepAspectRatio={covered}
          minWidth={covered ? 56 : card || b.link ? 170 : 85}
          minHeight={covered ? caption!.height + 40 : card ? 126 : b.link ? 96 : b.kind === 'text' ? 40 : 64}
          maxWidth={3800}
          maxHeight={3000}
          lineClassName="resize-line"
          handleClassName="resize-handle"
        />
      )}
      {!ink &&
        ports.map(([key, pos]) => (
          <Handle key={key} type="source" id={key} position={pos} className="port" />
        ))}
      <div
        data-block={b.kind}
        data-board-link={b.link?.board}
        data-cover={covered || undefined}
        data-photo={caption?.photo || undefined}
        data-image-background={background}
        data-tone={tone}
        data-start={ctx.connecting === id || undefined}
        className={'board-block ' + (typing ? 'typing ' : '') + (b.kind === 'ink' ? 'ink-block' : '')}
        style={style}
      >
        {ink ? (
          <Ink block={b} />
        ) : card ? (
          item && caption ? (
            <div
              className={'live-card' + (done ? ' is-done' : '')}
              data-cover-hash={item.cover || undefined}
              role={!caption.height ? 'img' : undefined}
              aria-label={!caption.height ? item.title : undefined}
            >
              {full && (
                <span
                  key={item.cover + full}
                  className="board-detail"
                  data-item={item.id}
                  aria-hidden="true"
                  style={{ bottom: caption.height }}
                />
              )}
              <Preview it={item} api={ctx.api} />
              {caption.height > 0 && (
                <div className="live-caption" style={{ height: caption.height }}>
                  {caption.title && <strong>{caption.title}</strong>}
                  {caption.detail && <span>{caption.detail}</span>}
                </div>
              )}
              {!caption.photo && (
                <button
                  className="live-open nodrag nopan"
                  aria-label={tr('Открыть ·') + ' ' + item.title}
                  onClick={(e) => {
                    e.stopPropagation()
                    ctx.open(item.id, id)
                  }}
                >
                  <ArrowUpRight />
                </button>
              )}
            </div>
          ) : (
            <div className="board-missing">
              <Trash2 />
              {item ? tr('В корзине') : tr('Материал удалён')}
            </div>
          )
        ) : (
          <>
            {b.kind === 'diamond' && (
              <svg className="diamond-base" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path d="M50 0L100 50L50 100L0 50Z" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            {typing ? (
              <InlineText block={b} />
            ) : b.link ? (
              <LinkCard block={b} />
            ) : (
              <div className="block-copy">
                {b.text || (
                  <span className="block-placeholder">
                    {b.kind === 'note' ? tr('Заметка') : b.kind === 'text' ? tr('Текст') : ''}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {done !== undefined && item && caption && (
        <button
          className="board-progress nodrag nopan"
          aria-label={(done ? tr('Снять отметку') : tr('Готово')) + ' · ' + item.title}
          aria-pressed={done}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            ctx.marking?.change(new Set([id]), !done)
          }}
        >
          {done ? <Check /> : <Circle />}
        </button>
      )}
      {!typing && <IncomingBadge node={id} />}
      {!typing && !ink && <DirectionBadges block={b} />}
    </div>
  )
  return (
    <>
      {content}
      {/* Keep the real content inert; only the painted geometry can be hit. */}
      {ink && data.outside && <Ink block={b} hit />}
    </>
  )
})
export const nodeTypes = { polka: PolkaBlock }
