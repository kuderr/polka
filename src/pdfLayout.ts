import { maxShelfHeight } from './cardWindow.ts'

// Keep native scrolling for both columns. Estimate unseen pages from the
// opening page. Only pages with different sizes need corrections to the track.
export function pageTrack(
  count: number,
  viewport: number,
  stride: number,
  sizes: ReadonlyMap<number, number> = new Map(),
  alignLast = true
) {
  let delta = 0
  const changes = [...sizes]
    .sort(([a], [b]) => a - b)
    .map(([page, height]) => {
      delta += height - stride
      return { page, delta }
    })
  const top = (page: number) => {
    let lo = 0,
      hi = changes.length
    while (lo < hi) {
      const i = Math.floor((lo + hi) / 2)
      if (changes[i].page < page) lo = i + 1
      else hi = i
    }
    return (page - 1) * stride + (lo ? changes[lo - 1].delta : 0)
  }
  const size = (page: number) => sizes.get(page) ?? stride
  const at = (y: number) => {
    let lo = 1,
      hi = count
    while (lo < hi) {
      const i = Math.ceil((lo + hi) / 2)
      if (top(i) <= y) lo = i
      else hi = i - 1
    }
    return lo
  }
  // Even the last short page must be able to reach the reading position.
  // Very long documents exceed the engine's CSS height limit. Compress the
  // scrollbar only, and keep the mounted pages at their original size.
  const extent = Math.max(top(count + 1), alignLast ? top(count) + viewport : viewport)
  const height = Math.min(maxShelfHeight, extent)
  const factor = height > viewport ? (extent - viewport) / (height - viewport) : 1
  const lead = Math.min(48, viewport / 4)
  function locate(scrollTop: number) {
    const y = Math.max(0, Math.min(height - viewport, scrollTop)) * factor
    const page = at(y + lead)
    const offset = (y - top(page)) / size(page)
    const first = Math.max(1, at(y) - 1)
    const last = Math.min(count, at(y + viewport) + 1)
    return { first, last, shift: y - y / factor, page, offset }
  }
  function position(page: number, offset = 0) {
    // When the viewport shrinks a page can straddle the reading line.
    const inset = Math.min(size(page) - lead - 1, Math.max(1 - lead, size(page) * offset))
    return Math.max(0, (top(page) + inset) / factor)
  }
  return { top, size, height, position, locate }
}
