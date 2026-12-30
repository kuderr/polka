// Constrain the height of the shelf, not the height of individual cards.
// The first and last mounted windows stay 1:1, so the two ends retain their
// natural spacing and neither spacer can become negative.
export const maxShelfHeight = 16_000_000
export type Span = { start: number; end: number; before: number; after: number; overflow: number }
export const initialSpan: Span = { start: 0, end: 60, before: 0, after: 0, overflow: 0 }

export function cardWindow(count: number, columns: number, stride: number, viewport: number) {
  const total = Math.ceil(count / columns)
  const height = Math.ceil(viewport / stride) + 1
  const margin = Math.max(height, Math.ceil(24 / columns))
  const rows = Math.min(total, height + 2 * margin)
  const length = total * stride
  const edge = rows * stride
  const overflow = Math.max(0, length - maxShelfHeight)
  function shift(position: number, extent: number) {
    if (!overflow || position <= edge) return 0
    if (position >= extent - edge) return overflow
    return (overflow * (position - edge)) / (extent - 2 * edge)
  }
  function offset(position: number) {
    return shift(position, maxShelfHeight)
  }
  function positionFor(index: number, inset: number) {
    const logical = Math.floor(index / columns) * stride - inset
    return logical - shift(logical, length)
  }
  function range(logical: number, previous?: Span): Span {
    const row = Math.max(0, Math.floor(logical / stride))
    // Retain an extra viewport. Most scroll events require neither a React
    // update nor a new preview request, even on a compressed scrollbar.
    if (
      previous &&
      previous.overflow === overflow &&
      previous.start % columns === 0 &&
      previous.before === (previous.start / columns) * stride &&
      previous.after === Math.max(0, total - Math.ceil(previous.end / columns)) * stride &&
      previous.end === Math.min(count, previous.start + rows * columns) &&
      (previous.start === 0 || row - previous.start / columns > margin / 2) &&
      (previous.end === count || previous.end / columns - row - height > margin / 2)
    )
      return previous
    const first = Math.max(0, Math.min(total - rows, row - margin))
    const last = first + rows
    return {
      start: first * columns,
      end: Math.min(count, last * columns),
      before: first * stride,
      after: (total - last) * stride,
      overflow,
    }
  }
  return { columns, stride, overflow, offset, positionFor, range }
}
