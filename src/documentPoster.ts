import type { Api } from './api'
import { contrast, raster, type Content, type Deck, type Document } from './office/content'
import type { Poster } from './posters'
import { readTable } from './structured/delimited'
import { decodeText } from './structured/fileText'
import { readJson, type JsonValue } from './structured/json'

type Context = CanvasRenderingContext2D
type DocumentPoster = Extract<Poster, { id: number }>
const width = 576
const height = 300
const paper = '#fdfcf9'
const ink = '#222d2b'
const ui = '-apple-system, system-ui, sans-serif'
const mono = 'Menlo, Consolas, monospace'

// Draw only into a bitmap. In particular links, markup and spreadsheet values
// are text. Never put document content into HTML or load a URL from the file.
function wrap(ctx: Context, text: string, space: number, limit: number) {
  const lines: string[] = []
  if (!(space > 0) || limit < 1) return lines
  let row = ''
  for (const word of text.slice(0, 900).split(/(\s+)/)) {
    if (!word) continue
    if (row && (word.includes('\n') || ctx.measureText(row + word).width > space)) {
      lines.push(row.trimEnd())
      if (lines.length >= limit) return lines
      row = ''
    }
    if (ctx.measureText(word).width > space) {
      for (const glyph of word) {
        if (row && ctx.measureText(row + glyph).width > space) {
          lines.push(row)
          if (lines.length >= limit) return lines
          row = ''
        }
        row += glyph
      }
    } else if (row || word.trim()) row += word
  }
  if (row) lines.push(row.trimEnd())
  return lines
}

// A cut-off number can look like a different, valid cell. End abbreviated
// values with an ellipsis and keep both edges of a character together.
function fitLine(ctx: Context, value: string, available: number) {
  const chars = Array.from(value.slice(0, 144))
  if (value.length <= 144 && ctx.measureText(value).width <= available) return value
  let low = 0
  let high = chars.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= available) low = mid
    else high = mid - 1
  }
  return chars.slice(0, low).join('') + '…'
}

function table(ctx: Context, rows: string[][], top = 0) {
  const sample = rows.slice(0, 7)
  const columns = Math.min(5, Math.max(0, ...sample.map((r) => r.length)))
  if (!columns) return
  ctx.font = '16px ' + ui
  const weights = Array.from({ length: columns }, (_, j) =>
    Math.min(170, Math.max(84, ...sample.map((r) => ctx.measureText((r[j] ?? '').slice(0, 24)).width + 24)))
  )
  const total = weights.reduce((sum, w) => sum + w, 0)
  const rowHeight = Math.min(48, height / Math.max(1, sample.length))
  sample.forEach((row, i) => {
    const y = top + i * rowHeight
    ctx.fillStyle = i === 0 ? '#d9ebe3' : i % 2 ? '#fdfefc' : '#f2f6f3'
    ctx.fillRect(0, y, width, rowHeight)
    ctx.font = (i === 0 ? '600 ' : '') + '16px ' + ui
    let x = 0
    for (let j = 0; j < columns; j++) {
      const w = (width * weights[j]) / total
      ctx.fillStyle = '#d1ddd6'
      ctx.fillRect(x, y, 1, rowHeight)
      const value = (row[j] ?? '').trim().slice(0, 100).replace(/\s+/g, ' ')
      let inset = 10
      if (/^#[0-9a-f]{6}$/i.test(value)) {
        ctx.fillStyle = value
        ctx.fillRect(x + 10, y + rowHeight / 2 - 8, 16, 16)
        inset = 31
      }
      ctx.fillStyle = i === 0 ? '#154738' : ink
      ctx.fillText(fitLine(ctx, value, w - inset - 8), x + inset, y + rowHeight / 2 + 5)
      x += w
    }
  })
}

function code(ctx: Context, text: string, json?: JsonValue) {
  ctx.fillStyle = '#202a30'
  ctx.fillRect(0, 0, width, height)
  ctx.font = '19px ' + mono
  let y = 33
  function line(label: string, value: string, depth: number) {
    const x = 22 + Math.min(depth, 12) * 22
    ctx.fillStyle = '#a1d6ed'
    if (label) ctx.fillText(label, x, y)
    ctx.fillStyle = value.startsWith('"') ? '#bce2be' : '#e1e4df'
    const start = x + ctx.measureText(label).width
    if (start < width - 18) ctx.fillText(fitLine(ctx, value, width - start - 18), start, y)
    y += 29
  }
  function visit(label: string, node: JsonValue, depth: number, suffix = '') {
    if (typeof node === 'string') return line(label, node.slice(0, 160) + suffix, depth)
    line(label, node.array ? '[' : '{', depth)
    for (const [i, part] of node.items.entries()) {
      if (y >= height) return
      visit(
        node.array ? '' : JSON.stringify(part.key.slice(0, 72)) + ': ',
        part.value,
        depth + 1,
        i < node.items.length - 1 ? ',' : ''
      )
    }
    if (y < height) line('', (node.array ? ']' : '}') + suffix, depth)
  }
  if (json !== undefined) visit('', json, 0)
  else {
    for (const str of text.trim().split(/\r\n?|\n/, 10)) line('', str, 0)
  }
}

function article(ctx: Context, blocks: Document['blocks'], images: HTMLImageElement[] = []) {
  let y = 24
  for (const block of blocks) {
    if (y >= height - 12) break
    if (block.kind === 'table') return table(ctx, block.rows, y)
    if (block.kind === 'image') {
      const img = images[block.image]
      if (!img) continue
      const h = Math.min(240, ((width - 56) * img.height) / img.width)
      const w = (img.width * h) / img.height
      ctx.drawImage(img, (width - w) / 2, y, w, h)
      y += h + 18
      continue
    }
    if (!block.text.trim()) continue
    const px = block.level === 1 ? 31 : block.level ? 24 : 20
    ctx.font = (block.level ? '650 ' : '') + px + 'px ' + ui
    ctx.fillStyle = ink
    for (const row of wrap(ctx, block.text, width - 58, 12)) {
      ctx.fillText(row, 28, y + px)
      y += px * 1.4
      if (y >= height) break
    }
    y += 10
  }
}

function textSample(ctx: Context, format: string, text: string) {
  if (format === 'csv' || format === 'tsv') {
    const rows = readTable(text, format === 'tsv', 7)
    if (Array.isArray(rows)) return table(ctx, rows)
  }
  if (format === 'markdown') {
    const blocks: Document['blocks'] = text
      .trim()
      .split(/\r?\n/, 32)
      .map((s) => ({
        kind: 'text',
        level: /^#{1,6}\s/.exec(s)?.[0].trim().length ?? 0,
        text: s.replace(/^#{1,6}\s+/, '').replace(/\*\*/g, ''),
      }))
    return article(ctx, blocks)
  }
  if (format === 'json' || format === 'jsonl') {
    const data = readJson(text, format === 'jsonl')
    if (typeof data !== 'string') return code(ctx, text, data.root)
  }
  code(ctx, text)
}

function slide(ctx: Context, deck: Deck, images: HTMLImageElement[]) {
  const page = deck.slides[0]
  // PowerPoint works in EMUs. Convert the coordinates before measuring text
  // so the browser never tries to construct a font hundreds of thousands of pixels tall.
  const scale = ctx.canvas.width / deck.width
  const background = page.background ?? '#ffffff'
  ctx.fillStyle = background
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  if (page.image !== null && images[page.image])
    ctx.drawImage(images[page.image], 0, 0, ctx.canvas.width, ctx.canvas.height)
  for (const shape of page.shapes.slice(0, 256)) {
    const [x, y, w, h] = shape.bounds.map((v) => v * scale)
    const [top, right, bottom, left] = shape.inset.map((v) => v * scale)
    ctx.save()
    ctx.translate(x + w / 2, y + h / 2)
    ctx.rotate((shape.angle * Math.PI) / 180)
    ctx.translate(-w / 2, -h / 2)
    ctx.beginPath()
    if (shape.oval) ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI)
    else ctx.rect(0, 0, w, h)
    ctx.clip()
    if (shape.fill) {
      ctx.fillStyle = shape.fill
      ctx.fillRect(0, 0, w, h)
    }
    if (shape.image !== null && images[shape.image]) ctx.drawImage(images[shape.image], 0, 0, w, h)
    const space = w - left - right
    let lineHeight = 0
    const paragraphs = []
    for (const paragraph of shape.lines.slice(0, 32)) {
      const line = { ...paragraph, size: Math.min(1152, paragraph.size * scale) }
      const font =
        (line.bold ? 'bold ' : '') +
        (line.italic ? 'italic ' : '') +
        line.size +
        'px ' +
        (line.serif ? 'Georgia, serif' : 'Arial, sans-serif')
      ctx.font = font
      const rows = wrap(ctx, line.text, space, 20)
      paragraphs.push({ line, font, rows })
      lineHeight += (rows.length * 1.12 + (paragraphs.length > 1 ? 0.2 : 0)) * line.size
      if (lineHeight >= h) break
    }
    const room = h - top - bottom - lineHeight
    let baseline = top + (shape.anchor === 'end' ? room : shape.anchor === 'center' ? room / 2 : 0)
    for (const [j, { line, font, rows }] of paragraphs.entries()) {
      ctx.fillStyle = line.color ?? contrast(shape.fill ?? background)
      ctx.textAlign = line.align
      ctx.font = font
      const start = left + (line.align === 'center' ? space / 2 : line.align === 'right' ? space : 0)
      if (j) baseline += line.size * 0.2
      for (const row of rows) {
        ctx.fillText(row, start, baseline + line.size * 0.91)
        baseline += line.size * 1.12
      }
    }
    ctx.restore()
  }
}

async function officeSample(canvas: HTMLCanvasElement, ctx: Context, data: Content, signal: AbortSignal) {
  const images: HTMLImageElement[] = []
  for (const encoded of data.images.slice(0, 24)) {
    signal.throwIfAborted()
    const img = new Image()
    const url = raster(encoded)
    try {
      img.src = url
      await img.decode()
      images.push(img)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  signal.throwIfAborted()
  if (data.kind === 'slides') {
    const scale = 1152 / Math.max(data.width, data.height)
    canvas.width = Math.round(data.width * scale)
    canvas.height = Math.round(data.height * scale)
    slide(ctx, data, images)
  } else if (data.kind === 'document') article(ctx, data.blocks, images)
  else table(ctx, data.sheets[0].rows)
}

export async function documentPoster(api: Api, file: DocumentPoster, signal: AbortSignal) {
  const canvas = document.createElement('canvas')
  canvas.width = 2 * width
  canvas.height = 2 * height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(2, 2)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, height)
  const { type, hash, size } = file
  try {
    if (type === 'pptx' || type === 'docx' || type === 'xlsx') {
      const excerpt = await api.office(hash, file.id, signal, true)
      if (excerpt.size > 6 * 1024 * 1024) return null
      signal.throwIfAborted()
      await officeSample(canvas, ctx, JSON.parse(await excerpt.text()), signal)
    } else {
      const end = 64 * 1024
      const blob =
        size > end
          ? await api.mediaRange(hash, { start: 0, end, size }, signal)
          : await api.media(hash, signal)
      if (blob.size > end) return null
      const sample = await decodeText(blob, size > end)
      if (!sample?.trim()) return null
      signal.throwIfAborted()
      textSample(ctx, type, sample)
    }
    signal.throwIfAborted()
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  } finally {
    canvas.width = canvas.height = 0
  }
}
