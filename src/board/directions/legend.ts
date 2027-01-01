import { tr } from '../../i18n.ts'
import { pictureLines } from '../pictureText.ts'
import type { Frame } from '../scene'
import { memberships, type Direction } from './projection.ts'

type Paint = CanvasRenderingContext2D
type Label = { number: string; name: string; color?: string }

// Include a number on each colored chip so a monochrome print still works.
// Allocate the legend before fitting the entire image to the PNG size limits.
export function directionLegend(
  bounds: Frame,
  directions: Direction[],
  common: boolean,
  foreground: string,
  background: string,
  measure: Paint
) {
  if (!directions.length) return
  const labels = new Map<number, Label>()
  directions.forEach(({ tag, color }, i) =>
    labels.set(tag.id, { number: String(i + 1), name: tag.name, color })
  )
  const entrance: Label = { number: '*', name: tr('Общий вход') }
  const entries = [...labels.values()]
  if (common) entries.push(entrance)
  const unit = Math.max(1, Math.max(bounds.width, bounds.height) / 2800)
  const columns = Math.max(
    1,
    Math.ceil(Math.sqrt(entries.length / 8)),
    Math.floor(bounds.width / (330 * unit))
  )
  const width = Math.max(bounds.width, (330 * columns + 64) * unit)
  const cell = (width / unit - 64) / columns
  // Keep long Unicode names legible. Squeezing a 100-character tag into
  // one cell can make even a high-resolution export unreadable.
  const font = '550 15px "Inter Variable", sans-serif'
  measure.save()
  measure.font = font
  const lines = entries.map(({ name }) =>
    pictureLines(name, cell - 64, 12, (s) => measure.measureText(s).width)
  )
  measure.restore()
  const rows: number[] = []
  let used = 0
  lines.forEach((text, index) => {
    if (index % columns === 0) rows.push(used)
    used = Math.max(used, rows[rows.length - 1] + text.length * 20 + 10)
  })
  const height = (44 + used) * unit
  const box = {
    x: bounds.x - (width - bounds.width) / 2,
    y: bounds.y - height,
    width,
    height: bounds.height + height,
  }
  const nodes = memberships(directions)
  function chip(ctx: Paint, label: Label) {
    ctx.fillStyle = label.color ?? foreground
    if (label.color) {
      ctx.beginPath()
      ctx.arc(6, 0, 5, 0, 2 * Math.PI)
      ctx.fill()
      ctx.strokeStyle = foreground
      ctx.lineWidth = 0.5
      ctx.stroke()
    }
    ctx.fillStyle = foreground
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.font = '650 13px "Inter Variable", sans-serif'
    ctx.fillText(label.number, label.color ? 16 : 3, 0)
  }
  return {
    box,
    draw(ctx: Paint) {
      ctx.save()
      ctx.translate(box.x + 32 * unit, box.y + 42 * unit)
      ctx.scale(unit, unit)
      entries.forEach((entry, index) => {
        ctx.save()
        ctx.translate((index % columns) * cell, rows[Math.floor(index / columns)])
        chip(ctx, entry)
        ctx.font = font
        lines[index].forEach((line, i) => ctx.fillText(line, entry.color ? 49 : 20, i * 20, cell - 64))
        ctx.restore()
      })
      ctx.restore()
    },
    mark(ctx: Paint, node: string | number[], x: number, y: number, width: number, shared = false) {
      const ids = typeof node === 'string' ? nodes.get(node)?.map((d) => d.tag.id) : node
      if (!ids?.length) return
      const entries = shared ? [entrance] : ids.map((id) => labels.get(id)).filter((l): l is Label => !!l)
      if (!entries.length) return
      const count = Math.max(1, Math.floor(width / 45))
      const visible = entries.slice(0, count)
      ctx.save()
      ctx.translate(x, y)
      ctx.fillStyle = background
      const w = shared ? 23 : 45 * visible.length + (entries.length > count ? 32 : 0)
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(-5, -11, w, 22, 6)
      else ctx.rect(-5, -11, w, 22)
      ctx.fill()
      ctx.save()
      ctx.strokeStyle = foreground
      ctx.globalAlpha = 0.18
      ctx.stroke()
      ctx.restore()
      for (const label of visible) {
        chip(ctx, label)
        ctx.translate(45, 0)
      }
      if (entries.length > count) ctx.fillText('+' + (entries.length - count), 0, 0)
      ctx.restore()
    },
  }
}
