import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { cardWindow, initialSpan, type Span } from './cardWindow'
import type { MotionGrid } from './Motion'

type Layout = ReturnType<typeof cardWindow> & { gap: number }
type Anchor = { location: string; index: number; columns: number; stride: number }

// Read the responsive grid instead of duplicating CSS breakpoints in JavaScript.
function measure(root: HTMLElement, count: number, list: boolean) {
  if (!root.firstElementChild) return
  const grid = getComputedStyle(root)
  const columns = list ? 1 : Math.max(1, grid.gridTemplateColumns.split(' ').length)
  const gap = parseFloat(grid.rowGap) || 0
  const stride = parseFloat(getComputedStyle(root.firstElementChild).height) + gap
  if (stride) return { ...cardWindow(count, columns, stride, window.innerHeight), gap }
}

function logicalPosition(root: HTMLElement, layout: Layout, position: number) {
  const offset = layout.offset(position)
  if (layout.overflow) root.style.setProperty('--shelf-shift', offset + 'px')
  return position + offset
}

function headerBottom() {
  return document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
}

export function useCardWindow(
  ids: number[],
  list: boolean,
  layout: string,
  location: string,
  target: number,
  clear: (id: number) => void
) {
  const grid = useRef<MotionGrid>(null)
  const [span, set] = useState<Span & { jump?: number }>(initialSpan)
  const rendered = useRef<Span>(span)
  const anchor = useRef<Anchor | null>(null)
  const count = ids.length
  const windowed = count > 120
  const view = windowed && span.start < count ? span : initialSpan
  const start = windowed ? view.start : 0
  const end = windowed ? view.end : count
  const previousPlace = useRef(location)

  // A new view may be taller than the old scroll area. Move only once its
  // spacers exist, before the next paint.
  useLayoutEffect(() => {
    rendered.current = span
    const root = grid.current?.root.current
    if (root && span.jump !== undefined)
      window.scrollBy({ top: root.getBoundingClientRect().top + span.jump, behavior: 'instant' })
  }, [span])

  useLayoutEffect(() => {
    if (previousPlace.current !== location) {
      previousPlace.current = location
      window.scrollTo({ top: 0 })
    }
    const root = grid.current?.root.current
    if (!windowed || !root?.firstElementChild) {
      set(initialSpan)
      anchor.current = null
      return
    }
    let size: Layout | undefined
    let inset = headerBottom()
    const update = (scroll: boolean, jump?: number) => {
      if (!size) return
      const { columns, stride } = size
      const position = jump ?? -root.getBoundingClientRect().top
      const logical = logicalPosition(root, size, position)
      // A restored row starts a few pixels below the header. If its gap
      // crosses the header, keep that row instead of creeping upward on
      // every view switch. Preserve the same item within a multi-card row.
      const row = Math.max(0, Math.floor((logical + inset + Math.max(8, size.gap)) / stride))
      const prior = anchor.current
      const index =
        prior && prior.location === location && Math.floor(prior.index / columns) === row
          ? prior.index
          : row * columns
      anchor.current = { location, index, columns, stride }
      const next = size.range(logical, jump === undefined ? rendered.current : undefined)
      if (jump !== undefined) set({ ...next, jump })
      else if (next !== rendered.current) {
        // A thumb jump can cross thousands of rows before the next animation
        // frame. Commit the new window during that scroll event.
        if (scroll) flushSync(() => set(next))
        else set(next)
      }
    }
    const resize = () => {
      size = measure(root, count, list)
      if (!size) return
      inset = headerBottom()
      const a = anchor.current
      const reflow =
        a &&
        a.location === location &&
        a.index > 0 &&
        a.index < count &&
        (a.columns !== size.columns || a.stride !== size.stride)
      update(false, reflow ? size.positionFor(a.index, inset + 4) : undefined)
    }
    const scroll = () => update(true)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(root)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', scroll, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('scroll', scroll)
    }
  }, [count, windowed, list, layout, location])
  useLayoutEffect(() => {
    if (!target) return
    const root = grid.current?.root.current
    const index = ids.indexOf(target)
    if (root?.firstElementChild && index >= 0) {
      const center = (size: Layout) => {
        const bottom = document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
        const jump = size.positionFor(index, (headerBottom() + bottom - size.stride) / 2)
        set({ ...size.range(logicalPosition(root, size, jump)), jump })
      }
      if (windowed && (index < start || index >= end)) {
        const size = measure(root, count, list)
        if (size) {
          center(size)
          return
        }
      }
      const button = root.querySelector<HTMLButtonElement>('[data-itemid="' + target + '"] .material-body')
      if (button) {
        const reveal = () => {
          const { top, bottom } = button.getBoundingClientRect()
          const actions =
            document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
          if (top >= headerBottom() + 2 && bottom <= actions - 12) return
          const size = windowed && measure(root, count, list)
          if (size && size.overflow) center(size)
          else button.scrollIntoView({ block: 'center', behavior: 'instant' })
        }
        button.focus({ preventScroll: true })
        reveal()
        // A keyboard reorder may still be animating the previous transform.
        const motion = button.closest('article')?.getAnimations()
        if (motion?.length)
          void Promise.allSettled(motion.map((a) => a.finished)).then(() => {
            if (document.activeElement === button) reveal()
          })
      }
    }
    clear(0)
  }, [target, ids, clear, start, end, count, list, windowed])
  return { grid, start, end, viewport: windowed ? view : undefined }
}
