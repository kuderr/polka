import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useReactFlow, useViewport } from '@xyflow/react'
import {
  inkBlock,
  inkPath,
  makeBlock,
  paintVariable,
  round,
  type Block,
  type Pair,
  type Tone,
  type Tool,
  type Point,
} from './scene'

type PaintTool = Exclude<Tool, 'select' | 'pan' | 'connect' | 'erase'>
export function Paint({
  tool,
  tone,
  weight,
  add,
  snap,
  onContextMenu,
}: {
  tool: PaintTool
  tone: Tone
  weight: number
  add: (b: Block) => void
  snap: boolean
  onContextMenu: React.MouseEventHandler<SVGSVGElement>
}) {
  const flow = useReactFlow()
  const draft = useRef<{ pointer: number; points: Pair[]; first: Point } | null>(null)
  const frame = useRef(0)
  const preview = useRef<SVGPathElement>(null)
  const [box, setBox] = useState<Block>()
  const ink = tool === 'ink'
  const color = 'var(' + paintVariable(tool, tone) + ')'
  const toPoint = (e: PointerEvent) =>
    flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: !ink && snap })
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const shape = (first: Point, p: Point) => {
    if (tool === 'ink') return
    const node = makeBlock(tool, first, tone)
    if (Math.abs(p.x - first.x) + Math.abs(p.y - first.y) > 14) {
      node.w = Math.max(95, round(Math.abs(p.x - first.x)))
      node.h = Math.max(50, round(Math.abs(p.y - first.y)))
      node.x = round(Math.min(p.x, first.x))
      node.y = round(Math.min(p.y, first.y))
    }
    return node
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || draft.current) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add('nowheel')
    const p = toPoint(e)
    draft.current = { pointer: e.pointerId, first: p, points: [[p.x, p.y]] }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const sheet = draft.current
    if (!sheet || e.pointerId !== sheet.pointer) return
    const p = toPoint(e)
    if (ink) {
      const last = sheet.points.at(-1)!
      if (Math.hypot(p.x - last[0], p.y - last[1]) < 1.6 / flow.getZoom()) return
      sheet.points.push([p.x, p.y])
      if (!frame.current)
        frame.current = requestAnimationFrame(() => {
          frame.current = 0
          if (sheet === draft.current)
            preview.current?.setAttribute('d', inkPath(sheet.points, weight, false))
        })
    } else setBox(shape(sheet.first, p))
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    const sheet = draft.current
    if (!sheet || e.pointerId !== sheet.pointer) return
    draft.current = null
    if (ink) {
      preview.current?.removeAttribute('d')
      add(inkBlock(sheet.points, tone, weight))
    } else {
      const block = shape(sheet.first, toPoint(e))
      setBox(undefined)
      if (block) add(block)
    }
  }
  const viewport = useViewport()
  return (
    <svg
      className={'paint-layer ' + (tool === 'text' ? 'text-layer' : '')}
      width="100%"
      height="100%"
      onContextMenu={onContextMenu}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onLostPointerCapture={(e) => e.currentTarget.classList.remove('nowheel')}
      onPointerCancel={() => {
        preview.current?.removeAttribute('d')
        draft.current = null
        setBox(undefined)
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      <g transform={'translate(' + viewport.x + ' ' + viewport.y + ') scale(' + viewport.zoom + ')'}>
        <path ref={preview} fill={color} />
        {box && (
          <rect
            width={box.w}
            height={box.h}
            x={box.x}
            y={box.y}
            fill={color}
            opacity=".54"
            rx={tool === 'ellipse' ? box.w / 2 : 10}
            ry={tool === 'ellipse' ? box.h / 2 : 10}
          />
        )}
      </g>
    </svg>
  )
}
