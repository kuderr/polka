import { useLayoutEffect, useRef, useState } from 'react'
import type { MotionGrid } from './Motion'

type Span = { start: number; end: number; before: number; after: number }
const initial: Span = { start: 0, end: 60, before: 0, after: 0 }
const same = (a: Span, b: Span) =>
  a.start === b.start && a.end === b.end && a.before === b.before && a.after === b.after

// The responsive grid owns the column count and row height. Read them from
// the rendered cards instead of duplicating CSS breakpoints in JavaScript.
function measure(root: HTMLElement, count: number, list: boolean) {
  const grid = getComputedStyle(root)
  const columns = list ? 1 : Math.max(1, grid.gridTemplateColumns.split(' ').length)
  const gap = parseFloat(grid.rowGap) || 0
  const stride = parseFloat(getComputedStyle(root.firstElementChild!).height) + gap
  if (!stride) return
  const total = Math.ceil(count / columns)
  const height = Math.ceil(window.innerHeight / stride) + 1
  const margin = Math.max(height, Math.ceil(24 / columns))
  const rows = Math.min(total, height + 2 * margin)
  return (position: number, index?: number) =>
    (previous: Span): Span => {
      const row =
        index === undefined ? Math.max(0, Math.floor(position / stride)) : Math.floor(index / columns)
      const first = Math.max(0, Math.min(total - rows, row - margin))
      const last = first + rows
      // Keep an extra viewport above and below. Most scroll events do not need
      // React work, a new preview request, or a new set of keyboard targets.
      if (
        index === undefined &&
        previous.start % columns === 0 &&
        previous.before === (previous.start / columns) * stride &&
        previous.after === Math.max(0, total - Math.ceil(previous.end / columns)) * stride &&
        previous.end === Math.min(count, previous.start + rows * columns) &&
        (previous.start === 0 || row - previous.start / columns > margin / 2) &&
        (previous.end === count || previous.end / columns - row - height > margin / 2)
      )
        return previous
      const next = {
        start: first * columns,
        end: Math.min(count, last * columns),
        before: first * stride,
        after: (total - last) * stride,
      }
      return same(previous, next) ? previous : next
    }
}

function reveal(button: HTMLButtonElement) {
  const { top, bottom } = button.getBoundingClientRect()
  const header = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
  const actions = document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
  if (top < header + 2 || bottom > actions - 12)
    button.scrollIntoView({ block: 'center', behavior: 'instant' })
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
  const [span, set] = useState(initial)
  const count = ids.length
  const windowed = count > 120
  const view = windowed && span.start < count ? span : initial
  const start = windowed ? view.start : 0
  const end = windowed ? view.end : count
  const previousPlace = useRef(location)
  useLayoutEffect(() => {
    if (previousPlace.current !== location) {
      previousPlace.current = location
      window.scrollTo({ top: 0 })
    }
    const root = grid.current?.root.current
    if (!windowed || !root?.firstElementChild) {
      set(initial)
      return
    }
    let calculate = measure(root, count, list)
    let frame = 0
    const update = () => {
      frame = 0
      if (calculate) set(calculate(-root!.getBoundingClientRect().top))
    }
    const resize = () => {
      if (!root.firstElementChild) return
      calculate = measure(root, count, list)
      update()
    }
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    const observer = new ResizeObserver(resize)
    observer.observe(root)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', scroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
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
      if (windowed && (index < start || index >= end)) {
        const around = measure(root, count, list)
        if (around) {
          set(around(0, index))
          return
        }
      }
      const button = root.querySelector<HTMLButtonElement>('[data-itemid="' + target + '"] .material-body')
      if (button) {
        button.focus({ preventScroll: true })
        reveal(button)
        // During a keyboard reorder the card still has its previous transform.
        // Recheck the resting position unless focus has already moved elsewhere.
        const motion = button.closest('article')?.getAnimations()
        if (motion?.length)
          void Promise.allSettled(motion.map((a) => a.finished)).then(() => {
            if (document.activeElement === button) reveal(button)
          })
      }
    }
    clear(0)
  }, [target, ids, clear, start, end, count, list, windowed])
  return { grid, start, end, viewport: windowed ? view : undefined }
}
