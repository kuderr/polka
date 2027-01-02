import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { cardWindow, initialSpan, type Span } from './cardWindow'
import type { MotionGrid } from './Motion'
import { galleryLayout, galleryMetrics, type Gallery } from './gallery'
import { watchRatios } from './imageMetrics'
import type { Item } from './model'
import type { ScrollPosition } from './tabs/position'

type Layout = ReturnType<typeof cardWindow> & { gap: number }
type Anchor = {
  location: string
  index: number
  width: number
  columns: number
  stride: number
  gallery?: Gallery
  inset: number
}

// When a shelf replaces a board during ResizeObserver delivery, WebKit
// can skip the shallower grid in that delivery. Measure it immediately,
// then subscribe on the next frame, after the outgoing canvas is gone.
function watchShelfSize(root: Element, measure: () => void) {
  measure()
  const observer = new ResizeObserver(measure)
  const frame = requestAnimationFrame(() => observer.observe(root))
  window.addEventListener('resize', measure)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    window.removeEventListener('resize', measure)
  }
}

function useGallery(
  grid: RefObject<MotionGrid | null>,
  items: Item[] | undefined,
  density: string,
  location: string,
  start: number,
  end: number
) {
  const metrics = useMemo(() => items && galleryMetrics(items), [items])
  const [dimensions, resize] = useState({ width: 0, height: 0 })
  const [revision, update] = useState(0)
  useLayoutEffect(() => {
    const root = grid.current?.root.current
    if (!root || !metrics) return
    function measure() {
      const width = root!.clientWidth
      const height = innerHeight
      resize((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    return watchShelfSize(root, measure)
  }, [grid, metrics, location])
  useLayoutEffect(() => {
    if (!metrics) return
    const refresh = () => {
      if (metrics.refresh(start, end)) update((v) => v + 1)
    }
    refresh()
    return watchRatios(refresh)
  }, [metrics, start, end])
  return useMemo(
    () =>
      metrics && dimensions.width
        ? galleryLayout(metrics, dimensions.width, density, dimensions.height)
        : undefined,
    [metrics, dimensions, density, revision]
  )
}

// Read the responsive grid instead of duplicating CSS breakpoints in JavaScript.
function measure(root: HTMLElement, count: number, list: boolean) {
  if (!root.firstElementChild) return
  const grid = getComputedStyle(root)
  const columns = list ? 1 : Math.max(1, grid.gridTemplateColumns.split(' ').length)
  const gap = parseFloat(grid.rowGap) || 0
  const stride = parseFloat(getComputedStyle(root.firstElementChild).height) + gap
  if (stride) return { ...cardWindow(count, columns, stride, window.innerHeight), gap }
}

// Short shelves keep natural caption heights. Use the actual row offsets,
// ignoring temporary animation transforms, instead of extrapolating row one.
function cardTop(root: HTMLElement, index: number) {
  const cards = root.children as HTMLCollectionOf<HTMLElement>
  return cards[index].offsetTop - cards[0].offsetTop
}

function naturalRowAt(root: HTMLElement, columns: number, y: number) {
  let lo = 0
  let hi = Math.ceil(root.childElementCount / columns)
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (cardTop(root, mid * columns) <= y) lo = mid
    else hi = mid
  }
  return lo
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
  clear: (id: number) => void,
  galleryItems?: Item[],
  density = 'normal',
  restore?: ScrollPosition
) {
  const grid = useRef<MotionGrid>(null)
  const [span, set] = useState<Span & { jump?: number }>(initialSpan)
  const [unlocked, retryTarget] = useState(0)
  const rendered = useRef<Span>(span)
  const pendingJump = useRef(false)
  const anchor = useRef<Anchor | null>(null)
  const count = ids.length
  const windowed = count > 120
  const view = windowed && span.start < count ? span : initialSpan
  const start = windowed ? view.start : 0
  const end = windowed ? view.end : count
  const previousPlace = useRef(location)
  const restored = useRef<{ location: string; scroll: ScrollPosition } | undefined>(undefined)
  useLayoutEffect(() => {
    if (restore) restored.current = { location, scroll: restore }
    else if (restored.current?.location !== location) restored.current = undefined
  }, [restore, location])
  const gallery = useGallery(grid, galleryItems, density, location, start, end)

  // A new view may be taller than the old scroll area. Move only once its
  // spacers exist, before the next paint.
  useLayoutEffect(() => {
    rendered.current = span
    pendingJump.current = false
    const root = grid.current?.root.current
    if (root && span.jump !== undefined)
      window.scrollBy({ top: root.getBoundingClientRect().top + span.jump, behavior: 'instant' })
  }, [span])

  useLayoutEffect(() => {
    if (previousPlace.current !== location) {
      previousPlace.current = location
      window.scrollTo({ top: 0 })
    }
    if (galleryItems && !gallery) return
    const root = grid.current?.root.current
    if (!root?.firstElementChild) {
      set(initialSpan)
      anchor.current = null
      return
    }
    let size: Layout | undefined
    let inset = headerBottom()
    const natural = !windowed && !gallery
    const update = (scroll: boolean, jump?: number) => {
      // Window resize and ResizeObserver can fire before React commits the
      // new spacers. Don't replace a queued jump with the old scroll position.
      if (!size || (pendingJump.current && jump === undefined)) return
      pendingJump.current = jump !== undefined
      const { columns, stride } = size
      const position = jump ?? -root.getBoundingClientRect().top
      const logical = logicalPosition(root, size, position)
      // A restored row starts a few pixels below the header. If its gap
      // crosses the header, keep that row instead of creeping upward on
      // every view switch. Preserve the same item within a multi-card row.
      const y = logical + inset + Math.max(8, size.gap)
      const row = natural ? naturalRowAt(root, columns, y) : Math.max(0, Math.floor(y / stride))
      const prior = anchor.current
      const index = gallery
        ? gallery.anchorAt(y, prior?.location === location ? prior.index : -1)
        : prior && prior.location === location && Math.floor(prior.index / columns) === row
          ? prior.index
          : row * columns
      anchor.current = {
        location,
        index,
        width: root.clientWidth,
        columns,
        stride,
        gallery,
        inset: gallery ? gallery.topOf(index) - logical : inset + 4,
      }
      if (!windowed) {
        if (jump !== undefined) set({ ...initialSpan, jump })
        else if (rendered.current !== initialSpan) set(initialSpan)
        return
      }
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
      size = gallery ?? measure(root, count, list)
      if (!size) return
      inset = headerBottom()
      const saved = restored.current?.scroll
      if (saved) {
        restored.current = undefined
        const index = saved.item === undefined ? -1 : ids.indexOf(saved.item)
        const offset = inset + (saved.offset ?? 0)
        if (index >= 0)
          return update(false, natural ? cardTop(root, index) - offset : size.positionFor(index, offset))
        if (saved.top) return update(false, saved.top - window.scrollY - root.getBoundingClientRect().top)
      }
      const a = anchor.current
      const reflow =
        a &&
        a.location === location &&
        a.index > 0 &&
        a.index < count &&
        (a.gallery !== gallery ||
          a.columns !== size.columns ||
          a.stride !== size.stride ||
          (natural && a.width !== root.clientWidth))
      const offset =
        gallery && a?.gallery && a.index < count
          ? Math.max(a.inset, inset + 12 - gallery.heightAt(a.index))
          : inset + 4
      if (!reflow) return update(false)
      update(false, natural ? cardTop(root, a.index) - offset : size.positionFor(a.index, offset))
    }
    const scroll = () => {
      // WebKit can deliver the previous jump's scroll after the next size
      // change. Let resize measure the new rows before interpreting it.
      if (anchor.current?.width === root.clientWidth) update(true)
    }
    const stop = watchShelfSize(root, resize)
    window.addEventListener('scroll', scroll, { passive: true })
    return () => {
      stop()
      window.removeEventListener('scroll', scroll)
    }
  }, [count, windowed, list, layout, location, gallery, galleryItems, restore])
  useLayoutEffect(() => {
    if (!target || (galleryItems && !gallery)) return
    // A reference can open a folder while its Radix dialog still locks the
    // page. WebKit restores the previous scroll position on unlock, so wait
    // for the final viewport before centering and focusing the target.
    const lock = 'data-scroll-locked'
    if (document.body.hasAttribute(lock)) {
      const observer = new MutationObserver(() => {
        if (document.body.hasAttribute(lock)) return
        observer.disconnect()
        retryTarget((n) => n + 1)
      })
      observer.observe(document.body, { attributes: true, attributeFilter: [lock] })
      return () => observer.disconnect()
    }
    const root = grid.current?.root.current
    const index = ids.indexOf(target)
    if (root?.firstElementChild && index >= 0) {
      const center = (size: Layout) => {
        const bottom = document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
        const inset = (headerBottom() + bottom - (gallery?.heightAt(index) ?? size.stride)) / 2
        const jump = size.positionFor(index, inset)
        // Mounting a distant row can resolve its cached ratios before the
        // scroll event. Reflow must follow the new card, not the old window.
        if (gallery && anchor.current) anchor.current = { ...anchor.current, index, inset }
        set({ ...size.range(logicalPosition(root, size, jump)), jump })
      }
      if (windowed && (index < start || index >= end)) {
        const size = gallery ?? measure(root, count, list)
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
          const size = windowed && (gallery ?? measure(root, count, list))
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
  }, [target, ids, clear, start, end, count, list, windowed, gallery, galleryItems, unlocked])
  return { grid, start, end, viewport: windowed ? view : undefined, gallery }
}
