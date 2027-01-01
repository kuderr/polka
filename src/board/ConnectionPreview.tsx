import { getBezierPath, useReactFlow, type ConnectionLineComponentProps, type Position } from '@xyflow/react'
import type { CardNode } from './Flow'
import type { Point } from './scene'

// Hit-test the topmost block, then only its four rendered ports. Use the same
// screen-space test for the live preview and the final pointer release.
export function nearestPort(point: Point, from: string) {
  const block = document
    .elementFromPoint(point.x, point.y)
    ?.closest<HTMLElement>('.work-area .react-flow__node:not(.outside-focus, .node-ink)')
  const id = block?.dataset.id
  if (!block || !id || id === from) return
  let nearest: { id: string; side: string; position: Position; center: Point } | undefined
  let distance = Infinity
  for (const port of block.querySelectorAll<HTMLElement>('.port.connectable.connectableend')) {
    const rect = port.getBoundingClientRect()
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    const d = Math.hypot(center.x - point.x, center.y - point.y)
    if (d < distance) {
      nearest = { id, side: port.dataset.handleid!, position: port.dataset.handlepos as Position, center }
      distance = d
    }
  }
  return nearest
}

export function ConnectionPreview(props: ConnectionLineComponentProps<CardNode>) {
  const flow = useReactFlow()
  const { fromX, fromY, fromPosition, toX, toY, toPosition, connectionStatus } = props
  // React Flow gives precedence to explicit handles, including their hit slop.
  const exact = connectionStatus === 'valid'
  const port = exact
    ? undefined
    : nearestPort(flow.flowToScreenPosition({ x: toX, y: toY }), props.fromNode.id)
  const target = port ? flow.screenToFlowPosition(port.center, { snapToGrid: false }) : { x: toX, y: toY }
  const [path] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: target.x,
    targetY: target.y,
    targetPosition: port?.position ?? toPosition,
  })
  return (
    <g pointerEvents="none">
      <path className="react-flow__connection-path" d={path} style={props.connectionLineStyle} />
      {(exact || port) && (
        <circle
          className="snap-port"
          cx={target.x}
          cy={target.y}
          r={7 / flow.getZoom()}
          fill="var(--action)"
          stroke="var(--background)"
          strokeWidth={2 / flow.getZoom()}
        />
      )}
    </g>
  )
}
