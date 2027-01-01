import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import { useReactFlowStoreApi } from '@xyflow/react'
import type { Graph } from './Flow'

type Props = {
  surface: RefObject<HTMLDivElement | null>
  graph: Graph
  remove: (ids: Set<string>) => void
}

export function EraseBox({ surface, graph, remove }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const erase = useEffectEvent(remove)
  const { viewportStore } = useReactFlowStoreApi()

  useLayoutEffect(() => {
    const area = surface.current
    const frame = box.current
    if (!area || !frame) return

    let cancel: (() => void) | undefined
    const start = (down: PointerEvent) => {
      cancel?.()
      if (
        down.button !== 0 ||
        down.ctrlKey ||
        down.metaKey ||
        down.altKey ||
        !down.isPrimary ||
        !(down.target instanceof Element) ||
        !down.target.matches('.react-flow__pane')
      )
        return

      down.preventDefault()
      area.setPointerCapture(down.pointerId)
      const origin = area.getBoundingClientRect()
      const x = down.clientX,
        y = down.clientY
      // Read geometry once from the projected scene, including curved paths.
      const elements = area.querySelectorAll<HTMLElement | SVGGElement>(
        ':is(.react-flow__node, .react-flow__edge)[data-id]:not(.outside-focus)'
      )
      const candidates = Array.from(elements, (element) => ({
        element,
        id: element.dataset.id!,
        rect: (element.querySelector('.react-flow__edge-path') ?? element).getBoundingClientRect(),
      }))
      const preview = (event: PointerEvent) => {
        const left = Math.max(origin.left, Math.min(x, event.clientX))
        const top = Math.max(origin.top, Math.min(y, event.clientY))
        const right = Math.min(origin.right, Math.max(x, event.clientX))
        const bottom = Math.min(origin.bottom, Math.max(y, event.clientY))
        const inside = new Set<string>()
        frame.hidden = right - left < 4 || bottom - top < 4
        if (!frame.hidden) {
          Object.assign(frame.style, {
            left: left - origin.left + 'px',
            top: top - origin.top + 'px',
            width: right - left + 'px',
            height: bottom - top + 'px',
          })
          for (const { id, rect } of candidates) {
            if (rect.left >= left && rect.top >= top && rect.right <= right && rect.bottom <= bottom)
              inside.add(id)
          }
          // Removing a block also removes all its incident wires in the same edit.
          for (const edge of graph.edges)
            if (!edge.data?.outside && (inside.has(edge.source) || inside.has(edge.target)))
              inside.add(edge.id)
        }
        for (const { id, element } of candidates) element.toggleAttribute('data-erasing', inside.has(id))
        return inside
      }
      const move = (event: PointerEvent) => {
        if (event.pointerId === down.pointerId) preview(event)
      }
      const finish = (event: PointerEvent) => {
        if (event.pointerId !== down.pointerId) return
        const ids = preview(event)
        stop()
        if (ids.size) erase(ids)
      }
      const controller = new AbortController()
      const { signal } = controller
      const stop = () => {
        cancel = undefined
        controller.abort()
        unsubscribe()
        frame.hidden = true
        for (const { element } of candidates) element.removeAttribute('data-erasing')
        if (area.hasPointerCapture(down.pointerId)) area.releasePointerCapture(down.pointerId)
      }
      cancel = stop
      const unsubscribe = viewportStore.subscribe((next, prev) => {
        if (next.transform !== prev.transform) stop()
      })
      area.addEventListener('pointermove', move, { signal })
      area.addEventListener('pointerup', finish, { signal })
      area.addEventListener('lostpointercapture', stop, { signal })
      area.addEventListener('pointercancel', stop, { signal })
      window.addEventListener('blur', stop, { signal })
    }
    area.addEventListener('pointerdown', start, true)
    return () => {
      area.removeEventListener('pointerdown', start, true)
      cancel?.()
    }
  }, [graph, surface, viewportStore])

  return <div ref={box} className="erase-box" hidden />
}
