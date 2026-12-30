import { cardWindow, type Span } from './cardWindow.ts'
import { imageOnly, knownRatio } from './imageMetrics.ts'
import type { Item } from './model.ts'

const caption = 48
// Keep an extreme panorama or a very tall scan usable. The preview always uses
// object-fit: contain, even while the local cover is still being decoded.
const normalized = (ratio: number, photo: boolean) =>
  Math.max(photo ? 0.4 : 0.8, Math.min(photo ? 3.8 : 2.8, ratio))

export function galleryMetrics(items: Item[]) {
  const ratios = new Float64Array(items.length)
  const captions = new Uint8Array(items.length)
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const photo = imageOnly(item)
    captions[i] = photo ? 0 : caption
    ratios[i] = normalized((item.cover && knownRatio(item.cover)) || (photo ? 1 : 1.45), photo)
  }
  // Inspect only the mounted window on image load. Never fetch images for layout.
  function refresh(start: number, end: number) {
    let changed = false
    for (let i = start; i < Math.min(end, items.length); i++) {
      const hash = items[i].cover
      const ratio = hash && knownRatio(hash)
      if (!ratio) continue
      const next = normalized(ratio, !captions[i])
      if (ratios[i] === next) continue
      ratios[i] = next
      changed = true
    }
    return changed
  }
  return { ratios, captions, refresh }
}

type Metrics = Pick<ReturnType<typeof galleryMetrics>, 'ratios' | 'captions'>
export type Gallery = ReturnType<typeof galleryLayout>

export function galleryLayout(
  { ratios, captions }: Metrics,
  width: number,
  density: string,
  viewport: number
) {
  const small = density === 'small'
  const large = density === 'large'
  const gap = width < 560 ? 8 : small ? 10 : 14
  const target = width < 560 ? (small ? 126 : large ? 240 : 166) : small ? 158 : large ? 302 : 220
  const count = ratios.length
  // Indices include the end sentinel. Horizontal pixels are bounded by the
  // viewport, while vertical positions can span millions of pixels.
  const Index = count <= 0xffff ? Uint16Array : Uint32Array
  const Horizontal = width <= 0xffff ? Uint16Array : Uint32Array
  const first = new Index(count + 1)
  const top = new Uint32Array(count + 1)
  const row = new Index(count)
  const left = new Horizontal(count)
  const widths = new Horizontal(count)
  let rows = 0
  // At height h each tile uses ratio * (h - caption) pixels. Solve for h
  // as each new photo arrives and close the row closest to the target height.
  for (let start = 0; start < count;) {
    let sum = 0
    let extra = 0
    let minimum = 0
    let height = Infinity
    let end = start
    while (end < count) {
      const r = ratios[end],
        c = captions[end]
      const next = (width - gap * (end - start) + extra + r * c) / (sum + r)
      minimum = Math.max(minimum, c + (c ? 96 : 72) / r)
      if (end > start && (next < minimum || target - next > height - target)) break
      height = next
      sum += r
      extra += r * c
      end++
      if (height <= target) break
    }
    height = Math.min(height, end === count ? target : target * 1.55)
    let x = 0
    for (let i = start; i < end; i++) {
      row[i] = rows
      left[i] = Math.round(x)
      x += ratios[i] * (height - captions[i])
      widths[i] = Math.max(1, Math.round(x) - left[i])
      x += gap
    }
    top[rows + 1] = top[rows] + Math.round(height) + gap
    first[++rows] = end
    start = end
  }

  // Reuse the shelf's compressed scrollbar in pixel units. Round its window
  // out to whole rows so the browser always lays out the original item order.
  const length = top[rows]
  const pixels = cardWindow(length, 1, 1, viewport)
  function rowAt(y: number) {
    let lo = 0,
      hi = rows
    while (lo + 1 < hi) {
      const middle = (lo + hi) >>> 1
      if (top[middle] <= y) lo = middle
      else hi = middle
    }
    return lo
  }
  function range(y: number, previous?: Span): Span {
    const window = pixels.range(y)
    const a = rowAt(window.start)
    const b = Math.min(rows, rowAt(window.end - 1) + 1)
    const start = first[a],
      end = first[b],
      before = top[a],
      after = length - top[b]
    if (
      previous &&
      previous.start === start &&
      previous.end === end &&
      previous.before === before &&
      previous.after === after &&
      previous.overflow === pixels.overflow
    )
      return previous
    return { start, end, before, after, overflow: pixels.overflow }
  }
  const heightAt = (index: number) => top[row[index] + 1] - top[row[index]] - gap
  const center = (i: number) => left[i] + widths[i] / 2
  function neighbor(index: number, direction: number) {
    const next = row[index] + direction
    if (next < 0 || next >= rows) return index
    let best = first[next]
    for (let i = best + 1; i < first[next + 1]; i++)
      if (Math.abs(center(i) - center(index)) < Math.abs(center(best) - center(index))) best = i
    return best
  }
  return {
    columns: 0,
    stride: target,
    gap,
    overflow: pixels.overflow,
    offset: pixels.offset,
    positionFor: (index: number, inset: number) => pixels.positionFor(top[row[index]], inset),
    range,
    heightAt,
    neighbor,
    topOf: (index: number) => top[row[index]],
    anchorAt: (y: number, prior: number) => {
      const r = rowAt(y)
      return row[prior] === r ? prior : first[r]
    },
    box: (i: number, start: number) => ({
      gridRow: row[i] - row[start] + 1,
      left: left[i],
      width: widths[i],
      height: heightAt(i),
    }),
  }
}
