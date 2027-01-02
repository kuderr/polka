import { useEffect, useEffectEvent, type RefObject } from 'react'
import { useReactFlow, type Viewport } from '@xyflow/react'

// A 12,000 px board needs less than 4% to show both ends on a phone.
export const minZoom = 0.001
export const maxZoom = 3.5

export function zoomAt(initial: Viewport, x: number, y: number, scale: number) {
  const zoom = Math.max(minZoom, Math.min(initial.zoom * scale, maxZoom))
  return {
    x: x - (x - initial.x) * (zoom / initial.zoom),
    y: y - (y - initial.y) * (zoom / initial.zoom),
    zoom,
  }
}

// React Flow handles pixel scrolling, pinch via Ctrl+wheel and direct touch.
// Line/page wheels and WebKit's desktop GestureEvents need a separate zoom path.
export function useBoardGestures(surface: RefObject<HTMLDivElement | null>, manual: () => void) {
  const flow = useReactFlow()
  useCanvasGestures(
    surface,
    () => flow.getViewport(),
    (next) => {
      manual()
      void flow.setViewport(next)
    }
  )
}

// The compact panel has no React Flow instance. Share the same pinch
// anchor, scale limits and WebKit gesture handling with its canvas.
export function useCanvasGestures(
  surface: RefObject<HTMLDivElement | null>,
  read: () => Viewport,
  update: (next: Viewport) => void,
  panWheel = false
) {
  const current = useEffectEvent(read)
  const move = useEffectEvent(update)

  useEffect(() => {
    const area = surface.current
    if (!area) return
    const canvas = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('.nowheel, [inert]')) return
      return panWheel ? area : target.closest('.react-flow, .paint-layer')
    }
    const anchor = (element: Element, event: MouseEvent) => {
      const rect = element.getBoundingClientRect()
      const x = Number.isFinite(event.clientX) ? event.clientX - rect.left : rect.width / 2
      const y = Number.isFinite(event.clientY) ? event.clientY - rect.top : rect.height / 2
      const initial = current()
      return (scale: number) => {
        if (!Number.isFinite(scale) || scale <= 0) return
        move(zoomAt(initial, x, y, scale))
      }
    }

    let pinch: ReturnType<typeof anchor> | undefined
    function wheel(event: WheelEvent) {
      const element = canvas(event)
      if (!element) return
      const paint = panWheel || element.classList.contains('paint-layer')
      if (!paint && !pinch && (event.ctrlKey || event.deltaMode === 0 || !event.deltaY)) return
      event.preventDefault()
      event.stopPropagation()
      if (pinch) return
      // The drawing overlay sits above the React Flow renderer.
      if (paint && !event.ctrlKey && !(panWheel && event.metaKey) && (panWheel || event.deltaMode === 0)) {
        const { x, y, zoom } = current()
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1
        move({ x: x - event.deltaX * unit, y: y - event.deltaY * unit, zoom })
        return
      }
      // Match React Flow's wheelDelta on the drawing overlay, including macOS pinch sensitivity.
      const factor = event.ctrlKey && navigator.userAgent.includes('Mac') ? 10 : 1
      const rate = event.deltaMode === 0 ? 0.002 : event.deltaMode === 1 ? 0.05 : 1
      anchor(element, event)(2 ** (-event.deltaY * rate * factor))
    }
    function start(event: Event) {
      const element = canvas(event)
      if (!element || matchMedia('(pointer: coarse)').matches) return
      event.preventDefault()
      pinch = anchor(element, event as MouseEvent)
    }
    function change(event: Event) {
      if (!pinch) return
      event.preventDefault()
      pinch((event as Event & { scale: number }).scale)
    }
    function end(event: Event) {
      if (pinch) event.preventDefault()
      pinch = undefined
    }
    const controller = new AbortController()
    const options = { capture: true, passive: false, signal: controller.signal }
    area.addEventListener('wheel', wheel, options)
    area.addEventListener('gesturestart', start, options)
    window.addEventListener('gesturechange', change, options)
    window.addEventListener('gestureend', end, options)
    window.addEventListener('blur', end, options)
    return () => controller.abort()
  }, [surface, panWheel])
}
