import { useLayoutEffect, useRef, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import { bounds, type Block, type Frame, type Point } from '../board/scene'
import { maxZoom, useCanvasGestures, zoomAt } from '../board/useBoardGestures'

type Size = { width: number; height: number }
const center = (size: Size) => ({ x: size.width / 2, y: size.height / 2 })
export function project(view: Viewport, point: Point) {
  return { x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom }
}
export function position(view: Viewport, box: Frame) {
  return {
    left: view.x + box.x * view.zoom,
    top: view.y + box.y * view.zoom,
    width: box.width * view.zoom,
    height: box.height * view.zoom,
  }
}
function frame(size: Size, box?: Frame) {
  const { x, y } = center(size)
  if (!box) return { x, y, zoom: 1 }
  const zoom = Math.min(maxZoom, size.width / box.width, size.height / box.height)
  return { x: x - (box.x + box.width / 2) * zoom, y: y - (box.y + box.height / 2) * zoom, zoom }
}

export function useCamera(box: Frame | undefined, nodes: Block[], active: boolean) {
  const surface = useRef<HTMLDivElement>(null)
  const [size, resize] = useState<Size>({ width: 1, height: 1 })
  const [manual, move] = useState<Viewport>()
  const view = manual ?? frame(size, box)
  const current = useRef(view)
  useLayoutEffect(() => {
    current.current = view
  }, [view])
  useLayoutEffect(() => {
    const area = surface.current!
    const observer = new ResizeObserver(() => {
      const width = area.clientWidth,
        height = area.clientHeight
      if (!width || !height || (width === size.width && height === size.height)) return
      // An automatic view keeps fitting. A hand-positioned one keeps the
      // same point under the center, including after inspecting a member.
      move((v) => v && { ...v, x: v.x + (width - size.width) / 2, y: v.y + (height - size.height) / 2 })
      resize({ width, height })
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [size])
  function pan(next: Viewport) {
    current.current = next
    move(next)
  }
  useCanvasGestures(
    surface,
    () => current.current,
    (next) => {
      if (active) pan(next)
    },
    true
  )
  function local(e: { clientX: number; clientY: number }) {
    const rect = surface.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function point(e?: { clientX: number; clientY: number }) {
    return project(current.current, e ? local(e) : center(size))
  }
  function zoom(direction: number) {
    const v = current.current
    pan(zoomAt(v, size.width / 2, size.height / 2, direction ? 1.25 ** direction : 1 / v.zoom))
  }
  function reveal(cards: Block[]) {
    const viewport = position(current.current, bounds(cards, 8))
    if (
      viewport.left >= 0 &&
      viewport.top >= 0 &&
      viewport.left + viewport.width <= size.width &&
      viewport.top + viewport.height <= size.height
    )
      return
    if (cards.length + nodes.length <= 12) move(undefined)
    else pan(frame(size, bounds(cards, 28)))
  }
  return {
    surface,
    view,
    pan,
    zoom,
    point,
    reveal,
    fit: () => move(undefined),
    viewport: {
      box: {
        ...project(view, { x: 0, y: 0 }),
        width: size.width / view.zoom,
        height: size.height / view.zoom,
      },
      scale: view.zoom * devicePixelRatio,
    },
    viewBox: [-view.x, -view.y, size.width, size.height].map((n) => n / view.zoom).join(' '),
  }
}
