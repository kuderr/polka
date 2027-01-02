import { tr } from '../i18n.ts'
import { getBezierPath, Position } from '@xyflow/react'
import { save, type Api } from '../api'
import { source, type BoardInfo, type Item, type Tag } from '../model'
import type { BoardFile } from './document'
import { detailedImage } from './detail'
import { boardCaption, boardItems, fitImage, imageBackground } from './images'
import { needsDetail } from './raster'
import { pictureLines } from './pictureText'
import { directionLegend } from './directions/legend'
import { buildDirections } from './directions/projection'
import {
  bounds,
  inkPath,
  ports,
  paintVariable,
  toneFor,
  toneNames,
  type Side,
  type Block,
  type Frame,
} from './scene'

type Paint = CanvasRenderingContext2D
// Computed styles are live. Snapshot them before awaiting fonts or cover images
// so a theme change during export cannot mix two palettes in the same picture.
function snapshotColors(frame: HTMLElement) {
  const css = getComputedStyle(frame)
  const variables = [
    '--canvas',
    '--background',
    '--foreground',
    '--muted',
    '--muted-foreground',
    '--post',
    '--pencil',
    '--board-card',
    '--board-card-border',
    '--board-label',
    '--board-wire',
    ...Object.keys(toneNames).map((tone) => '--paint-' + tone),
  ]
  return Object.fromEntries(variables.map((key) => [key, css.getPropertyValue(key).trim()]))
}
const side: Record<Side, Position> = {
  l: Position.Left,
  r: Position.Right,
  b: Position.Bottom,
  t: Position.Top,
}
function rounded(ctx: Paint, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(w / 2, h / 2, r))
  else ctx.rect(x, y, w, h)
}
function words(
  ctx: Paint,
  text: string,
  x: number,
  y: number,
  width: number,
  line: number,
  limit: number,
  center = false
) {
  const lines = pictureLines(text, width, limit, (value) => ctx.measureText(value).width)
  ctx.textAlign = center ? 'center' : 'left'
  const top = center ? y - (line * lines.length) / 2 : y
  for (let k = 0; k < lines.length; k++) {
    ctx.fillText(lines[k], x, top + (k + 0.78) * line, width)
  }
}
export type ReferenceCovers = Map<string, HTMLImageElement | null>
type Rendered = { hash: string; thumb: HTMLImageElement; detail: HTMLImageElement | null }
function renderedImages(frame: HTMLElement) {
  const ready = new Map<string, Rendered>()
  for (const card of frame.querySelectorAll<HTMLElement>('.node-card .live-card[data-cover-hash]')) {
    const id = card.closest<HTMLElement>('.node-card')?.dataset.id
    const thumb = card.querySelector<HTMLImageElement>('.preview .remote')
    if (id && thumb?.naturalWidth)
      ready.set(id, {
        hash: card.dataset.coverHash!,
        thumb,
        detail: card.querySelector('.board-detail img'),
      })
  }
  return ready
}

async function preview(
  ctx: Paint,
  it: Item,
  api: Api,
  n: Block,
  colors: ReturnType<typeof snapshotColors>,
  scale: number,
  live?: Rendered,
  signal?: AbortSignal,
  references?: ReferenceCovers
) {
  const caption = boardCaption(it)
  const w = n.w,
    h = Math.max(1, n.h - caption.height)
  let captionY = h
  ctx.save()
  rounded(ctx, 0, 0, w, h, 0)
  ctx.clip()
  if (!caption.photo) {
    ctx.fillStyle = colors[it.kind === 'note' && !it.cover ? '--post' : '--muted']
    ctx.fillRect(0, 0, w, h)
  }
  let painted = false
  const poster = !it.cover && it.kind === 'file' && references?.get('file:' + it.attachment)
  if (poster || (it.cover && references?.get(it.cover) !== null))
    try {
      // Reuse already decoded thumbnails. Offscreen covers and larger originals
      // are read one at a time to keep memory bounded on large boards.
      const current = live?.hash === it.cover ? live : undefined
      let thumb = poster || current?.thumb || references?.get(it.cover)
      let src = ''
      try {
        if (!thumb?.naturalWidth) {
          references?.set(it.cover, null)
          thumb = new Image()
          thumb.src = src = URL.createObjectURL(await api.media(it.cover, signal))
          await thumb.decode()
          signal?.throwIfAborted()
          references?.set(it.cover, thumb)
        }
        let image = thumb
        if (!references && needsDetail(w * scale, h * scale, thumb))
          image = current?.detail || (await detailedImage(api, it, thumb, true)) || thumb
        const fit = fitImage(w, h, image.naturalWidth / image.naturalHeight)
        const x = (w - fit.w) / 2,
          y = (h - fit.h) / 2
        // Keep the matte in this node's layer, inside the actual image bounds.
        const background = caption.photo && imageBackground(n)
        if (background) {
          ctx.fillStyle = background
          ctx.fillRect(x, y, fit.w, fit.h)
        }
        ctx.drawImage(image, x, y, fit.w, fit.h)
        if (caption.photo) captionY = (h + fit.h) / 2
        painted = true
      } finally {
        if (src) URL.revokeObjectURL(src)
      }
    } catch {
      /* A text preview is still useful if an attachment is unavailable. */
    }
  if (!painted && caption.photo && references) {
    ctx.fillStyle = colors['--muted']
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = colors['--muted-foreground']
    ctx.font = '14px sans-serif'
    words(
      ctx,
      caption.title ? tr('Не удалось показать изображение') : it.title,
      w / 2,
      h / 2,
      w - 15,
      18,
      2,
      true
    )
  }
  if (!painted && !caption.photo) {
    ctx.fillStyle = colors[it.kind === 'note' ? '--pencil' : '--foreground']
    ctx.font = '500 14px "Inter Variable", sans-serif'
    words(
      ctx,
      it.body || it.description || source(it),
      15,
      14,
      w - 30,
      20,
      Math.max(1, Math.floor((h - 23) / 20))
    )
  }
  ctx.restore()
  if (!caption.height) return
  if (caption.photo) {
    const center = w / 2
    if (caption.title) {
      ctx.fillStyle = colors['--foreground']
      ctx.font = '620 14px "Inter Variable", sans-serif'
      words(ctx, caption.title, center, captionY + 17, w, 20, 1, true)
    }
    if (caption.detail) {
      ctx.fillStyle = colors['--muted-foreground']
      ctx.font = '12px "Inter Variable", sans-serif'
      words(ctx, caption.detail, center, captionY + (caption.title ? 38 : 17), w, 17, 1, true)
    }
    return
  }
  ctx.fillStyle = colors['--foreground']
  ctx.font = '620 14px "Inter Variable", sans-serif'
  words(ctx, caption.title, 12, h + 7, Math.max(1, w - 24), 17, 2)
  ctx.font = '12px "Inter Variable", sans-serif'
  ctx.fillStyle = colors['--muted-foreground']
  words(ctx, caption.detail, 12, n.h - 22, Math.max(1, w - 24), 15, 1)
}
export async function savePicture(
  file: BoardFile,
  items: Item[],
  api: Api,
  frame: HTMLElement,
  tags?: Tag[],
  boards?: BoardInfo[]
) {
  const blob = await pictureBlob(file, items, api, frame, tags, boards)
  return save(blob, 'Polka - ' + file.name.replace(/[^\p{L}\p{N} _.-]/gu, '_') + '.png')
}

export async function pictureBlob(
  file: BoardFile,
  items: Item[],
  api: Api,
  frame: HTMLElement,
  tags?: Tag[],
  boards?: BoardInfo[],
  signal?: AbortSignal,
  progress = false
) {
  const canvas = document.createElement('canvas')
  try {
    await renderPicture(canvas, file, items, api, frame, tags, boards, signal, progress)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error(tr('Не удалось создать PNG')))), 'image/png')
    )
  } finally {
    // Drop the backing store before saving, including after a failed encode.
    canvas.width = canvas.height = 0
  }
}

export async function renderPicture(
  canvas: HTMLCanvasElement,
  file: BoardFile,
  items: Item[],
  api: Api,
  frame: HTMLElement,
  tags?: Tag[],
  boards?: BoardInfo[],
  signal?: AbortSignal,
  progress = false,
  reference?: { covers: ReferenceCovers; recent?: number[]; viewport?: { box: Frame; scale: number } }
) {
  const { nodes, edges } = file.scene
  if (!nodes.length) throw Error(tr('На доске пока ничего нет'))
  const colors = snapshotColors(frame)
  const images = renderedImages(frame)
  const library = boardItems(nodes, items)
  // Keep the 24-cover budget across moves. Give newly inserted images a
  // slot even on a large board. Otherwise preserve the saved scene order.
  const { covers, recent, viewport } = reference ?? {}
  const wanted = new Set<string>()
  if (covers) {
    for (const id of recent ?? []) {
      const item = library.get(id)
      if (item?.cover && !item.trashed) wanted.add(item.cover)
      if (wanted.size === 24) break
    }
    for (const n of nodes) {
      if (wanted.size === 24) break
      const item = n.item && library.get(n.item)
      if (item && !item.trashed && item.cover) wanted.add(item.cover)
    }
    // Retain already decoded document frames while a card moves or changes
    // position. Real covers always take priority within the same budget.
    for (const n of nodes) {
      if (wanted.size === 24) break
      const item = n.item && library.get(n.item)
      if (!item || item.trashed || item.cover || !item.attachment) continue
      const key = 'file:' + item.attachment
      if (covers.get(key)) wanted.add(key)
    }
    for (const [hash, image] of covers) if (!image || !wanted.has(hash)) covers.delete(hash)
  }
  const content = bounds(nodes, covers ? 28 : 72)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error(tr('Не удалось подготовить изображение'))
  await document.fonts.ready
  signal?.throwIfAborted()
  const legend = directionLegend(
    content,
    buildDirections(file.scene, library, tags),
    nodes.some((n) => n.common),
    colors['--foreground'],
    colors['--background'],
    ctx
  )
  const box = viewport?.box ?? legend?.box ?? content
  const scale = Math.min(
    viewport?.scale ?? 2,
    2,
    8192 / box.width,
    8192 / box.height,
    Math.sqrt(16e6 / (box.width * box.height))
  )
  canvas.width = Math.ceil(box.width * scale)
  canvas.height = Math.ceil(box.height * scale)
  ctx.fillStyle = colors['--canvas']
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.translate(-box.x, -box.y)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  legend?.draw(ctx)
  for (const e of edges) {
    const from = byId.get(e.from),
      to = byId.get(e.to)
    if (!from || !to) continue
    const a = ports(from, e.start || 'r'),
      b = ports(to, e.end || 'l')
    const [curve, x, y] = getBezierPath({
      sourceX: a.x,
      sourceY: a.y,
      sourcePosition: side[e.start || 'r'],
      targetX: b.x,
      targetY: b.y,
      targetPosition: side[e.end || 'l'],
    })
    ctx.save()
    ctx.lineWidth = 2
    ctx.strokeStyle = ctx.fillStyle = colors[paintVariable('wire', e.tone)]
    if (e.dashed) ctx.setLineDash([6, 5])
    ctx.stroke(new Path2D(curve))
    if (!e.plain) {
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.rotate({ l: 0, r: Math.PI, b: -Math.PI / 2, t: Math.PI / 2 }[e.end || 'l'])
      ctx.fill(new Path2D('M0 0 L-12 -6 L-12 6 Z'))
      ctx.restore()
    }
    if (e.text) {
      ctx.font = '500 13px "Inter Variable", sans-serif'
      const w = ctx.measureText(e.text).width + 14
      ctx.fillStyle = colors['--background']
      rounded(ctx, x - w / 2, y - 13, w, 25, 5)
      ctx.fill()
      ctx.textAlign = 'center'
      ctx.fillStyle = colors['--foreground']
      ctx.fillText(e.text, x, y + 4)
    }
    ctx.restore()
    if (e.tagIds?.length) legend?.mark(ctx, e.tagIds, x - 21, y + (e.text ? 26 : 15), 140)
  }
  for (const n of nodes) {
    signal?.throwIfAborted()
    ctx.save()
    ctx.translate(n.x, n.y)
    const { w, h } = n,
      ink = colors[paintVariable(n.kind, n.tone)]
    ctx.fillStyle = ink
    if (n.kind === 'card') {
      const row = library.get(n.item!)
      // Keep every placement interactive. Large reference scenes replace
      // excess thumbnails with text and never download originals in bulk.
      const it = covers && row?.cover && !row.trashed && !wanted.has(row.cover) ? { ...row, cover: '' } : row
      if (!it || it.trashed || it.kind !== 'image' || !it.cover) {
        rounded(ctx, 0, 0, w, h, it?.cover && !it.trashed ? 0 : 12)
        ctx.fillStyle = colors['--board-card']
        ctx.shadowColor = '#252f3720'
        ctx.shadowBlur = 15
        ctx.shadowOffsetY = 3
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.strokeStyle = colors['--board-card-border']
        ctx.stroke()
        ctx.clip()
      }
      if (it && !it.trashed) await preview(ctx, it, api, n, colors, scale, images.get(n.id), signal, covers)
      else {
        ctx.fillStyle = colors['--muted-foreground']
        ctx.font = '14px sans-serif'
        words(ctx, tr('В корзине'), w / 2, h / 2, w - 15, 18, 1, true)
      }
    } else if (n.kind === 'ink') {
      ctx.fill(new Path2D(inkPath(n.points || [], n.weight || 4)))
    } else {
      const simple = n.kind === 'text',
        note = n.kind === 'note',
        diamond = n.kind === 'diamond'
      if (!simple) {
        ctx.beginPath()
        if (diamond) {
          ctx.moveTo(w / 2, 0)
          ctx.lineTo(w, h / 2)
          ctx.lineTo(w / 2, h)
          ctx.lineTo(0, h / 2)
          ctx.closePath()
        } else if (n.kind === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
        else rounded(ctx, 0, 0, w, h, note ? 6 : 14)
        ctx.fill()
        ctx.strokeStyle = '#171d2520'
        ctx.stroke()
        ctx.clip()
      }
      const line = simple ? 29 : 22,
        align = !simple && !note
      ctx.fillStyle = simple
        ? ink
        : colors[toneFor(n.kind, n.tone) === 'paper' ? '--foreground' : '--board-label']
      ctx.font = simple ? '600 22px "Inter Variable", sans-serif' : '500 16px "Inter Variable", sans-serif'
      const target =
        n.link &&
        (boards?.find((b) => b.id === n.link!.board)?.name ?? tr('Ссылка на доску') + ' ' + n.link.board)
      words(
        ctx,
        target ? '↗ ' + target + (n.text ? '\n' + n.text : '') : n.text || '',
        align ? w / 2 : 15,
        align ? h / 2 : simple ? 8 : 15,
        diamond ? w * 0.63 : w - 28,
        line,
        Math.max(1, Math.floor((h - 16) / line)),
        align
      )
    }
    ctx.restore()
    if (progress && n.kind === 'card' && n.done) {
      ctx.save()
      ctx.translate(n.x + 17, n.y + 17)
      ctx.fillStyle = '#21724c'
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, 0, 11, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      ctx.stroke(new Path2D('M-5 0 L-1 4 L5 -4'))
      ctx.restore()
    }
    if (legend && (n.common || n.tagIds?.length || n.kind === 'card')) {
      const item = n.item && library.get(n.item)
      if (n.kind !== 'card' || (item && !item.trashed))
        legend.mark(ctx, n.id, n.x, n.y + n.h + 16, n.w, n.common)
    }
  }
  signal?.throwIfAborted()
  return box
}
