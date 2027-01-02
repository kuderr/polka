import type { RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

type Parts = {
  size: number
  read: (start: number, end: number, signal: AbortSignal) => Promise<Blob>
}

function fit(canvas: HTMLCanvasElement, width: number, height: number) {
  const scale = Math.min(1152 / Math.max(width, height), Math.sqrt(720000 / (width * height)))
  if (!(scale > 0 && Number.isFinite(scale) && Math.min(width, height) * scale >= 1))
    throw Error('Invalid dimensions')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  return scale
}

async function firstPage(canvas: HTMLCanvasElement, file: Blob, signal: AbortSignal, parts?: Parts) {
  const { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } =
    await import('pdfjs-dist/legacy/build/pdf.mjs')
  signal.throwIfAborted()
  const data = await file.arrayBuffer()
  signal.throwIfAborted()
  GlobalWorkerOptions.workerSrc = worker
  const range = parts && new PDFDataRangeTransport(parts.size, new Uint8Array(data), true)
  const task = getDocument({
    ...(range ? { range, rangeChunkSize: file.size, disableStream: true, disableAutoFetch: true } : { data }),
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: true,
    maxImageSize: 16000000,
    canvasMaxAreaInBytes: 32 * 1024 * 1024,
    verbosity: 0,
  })
  let render: RenderTask | undefined
  const reads = new AbortController()
  let cancel!: () => void
  const interrupted = new Promise<never>((_, reject) => {
    cancel = () => reject(Error('PDF poster cancelled'))
  })
  if (range && parts) {
    // Let PDF.js ask for cross-references, fonts and images on page one.
    // Serialize its reads and stop even if a damaged document stalls.
    let pending = Promise.resolve()
    range.requestDataRange = (start, end) => {
      pending = pending
        .then(async () => {
          const chunk = await parts.read(start, end, reads.signal)
          const data = await chunk.arrayBuffer()
          if (!reads.signal.aborted) range.onDataRange(start, new Uint8Array(data))
        })
        .catch(cancel)
    }
  }
  async function paint() {
    const doc = await task.promise
    signal.throwIfAborted()
    const page = await doc.getPage(1)
    signal.throwIfAborted()
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: fit(canvas, width, height) })
    render = page.render({ canvas, viewport, annotationMode: 0 })
    await render.promise
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await Promise.race([paint(), interrupted])
  } finally {
    signal.removeEventListener('abort', cancel)
    reads.abort()
    render?.cancel()
    await task.destroy().catch(() => {})
  }
}

function ready(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    let timer: number | undefined, callback: number | undefined
    function finish(e?: Event) {
      clearTimeout(timer)
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      video.removeEventListener(event, finish)
      video.removeEventListener('error', finish)
      signal.removeEventListener('abort', finish)
      if (!e || e.type === event) resolve()
      else reject(Error('Video unavailable'))
    }
    if (event === 'frame') {
      // Paused videos don't always get a compositor callback.
      callback = video.requestVideoFrameCallback?.(() => finish())
      timer = window.setTimeout(finish, 80)
    } else video.addEventListener(event, finish)
    video.addEventListener('error', finish)
    signal.addEventListener('abort', finish)
  })
}

// Sample a small grid so a fade from black or blank title card doesn't win
// just because it's first. Keep the last frame for genuinely dark clips.
function sample(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas
  const { data } = ctx.getImageData(0, 0, width, height)
  let min = 255,
    max = 0
  for (let y = 1; y < 16; y++)
    for (let x = 1; x < 16; x++) {
      const i = 4 * (width * Math.floor((height * y) / 16) + Math.floor((width * x) / 16))
      if (!data[i + 3]) continue
      const value = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  return max < min ? 'empty' : max - min < 20 ? 'flat' : 'image'
}

async function movieBox(file: Blob, start: number, signal: AbortSignal) {
  const box = new DataView(await file.slice(start, start + 8).arrayBuffer())
  signal.throwIfAborted()
  if (box.byteLength < 8) return
  return { size: box.getUint32(0), tag: new TextDecoder().decode(box.buffer.slice(4)) }
}

// The native video element cannot attach a Bearer header. Keep the start
// and trailing index at their original offsets in a private blob. Reuse
// one small block for the unread middle. Seek only near the beginning.
async function sampleFile(head: Blob, type: string, parts: Parts, signal: AbortSignal) {
  const offset = parts.size - 2 * 1024 * 1024
  const tail = await parts.read(offset, parts.size, signal)
  signal.throwIfAborted()
  if (type === 'video/mp4' || type === 'video/quicktime') {
    // WebKitGTK rejects non-media boxes larger than 32 MiB. Drop oversized
    // top-level padding only after the media, with nothing but a final
    // index (or EOF) following it. All sample offsets must stay intact.
    let media = false
    for (let start = 0, count = 0; start + 8 <= head.size && count < 64; count++) {
      const box = await movieBox(head, start, signal)
      if (!box || box.size < 8 || start + box.size > parts.size) break
      const { tag, size } = box
      if (tag === 'mdat') media = true
      const end = start + size
      if (media && (tag === 'free' || tag === 'skip') && end >= offset) {
        if (end === parts.size) return head.slice(0, start)
        const rest = tail.slice(end - offset)
        const index = await movieBox(rest, 0, signal)
        if (index?.tag === 'moov' && index.size === rest.size) return new Blob([head.slice(0, start), rest])
        break
      }
      start = end
    }
  }
  const gap = offset - head.size
  const zero = new Blob([new Uint8Array(256 * 1024)])
  const padding = Array<Blob>(Math.floor(gap / zero.size)).fill(zero)
  return new Blob([head, ...padding, zero.slice(0, gap % zero.size), tail])
}

async function still(
  canvas: HTMLCanvasElement,
  head: Blob,
  type: string,
  signal: AbortSignal,
  parts?: Parts
) {
  const file = parts ? await sampleFile(head, type, parts, signal) : head
  const video = document.createElement('video')
  video.defaultMuted = video.muted = true
  video.playsInline = true
  // Ask for metadata first. Streaming an entire local blob before a
  // seek can fail while WebKit is loading the index at the end.
  video.preload = 'metadata'
  const url = URL.createObjectURL(file.slice(0, file.size, type))
  try {
    // WebKitGTK can report a completed seek yet draw fully transparent
    // pixels for detached videos. Keep a muted, inert decoder in the
    // viewport for the duration of this job, without starting playback.
    video.inert = true
    video.className = 'poster-decoder'
    document.body.append(video)
    video.src = url
    await ready(video, 'loadedmetadata', signal)
    const { videoWidth: w, videoHeight: h, duration } = video
    if (w * h > 16000000 || !(duration > 0)) throw Error('Invalid video')
    fit(canvas, w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    // WebM recordings without a duration index can still yield a first frame.
    const span = parts ? Math.min((duration * head.size) / parts.size, 5) : duration
    const times = Number.isFinite(duration) ? [0.12, 0.45, 0.75].map((f) => Math.min(span * f, 3600)) : [0]
    let frame
    for (const time of times) {
      if (time) {
        video.currentTime = time
        if (video.seeking) await ready(video, 'seeked', signal)
      } else if (video.readyState < 2) {
        // Without a seek, Safari can stay at HAVE_METADATA indefinitely.
        video.preload = 'auto'
        await ready(video, 'loadeddata', signal)
      }
      // seeked/loadeddata may precede the actual pixels in WebKit. Retry the
      // same position before seeking again, never play the clip to advance it.
      for (let attempt = 0; attempt < 6; attempt++) {
        if (attempt) await ready(video, 'frame', signal)
        signal.throwIfAborted()
        if (video.readyState < 2) continue
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        frame = sample(ctx)
        if (frame === 'image') return
      }
    }
    if (frame !== 'flat') throw Error('No decoded frame')
  } finally {
    video.remove()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export async function renderPoster(file: Blob, type: string, signal: AbortSignal, parts?: Parts) {
  // Do not hand a renamed playlist, HTML document or arbitrary link to a
  // native media player. Only local byte-backed containers are candidates.
  const header = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer())
  signal.throwIfAborted()
  const pdf = type === 'application/pdf'
  if (
    pdf
      ? !header.includes('%PDF-')
      : type === 'video/webm'
        ? !header.startsWith('\x1aE\xdf\xa3')
        : type === 'video/ogg'
          ? !header.startsWith('OggS')
          : !['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(header.slice(4, 8))
  )
    return null
  const canvas = document.createElement('canvas')
  try {
    if (pdf) await firstPage(canvas, file, signal, parts)
    else await still(canvas, file, type, signal, parts)
    signal.throwIfAborted()
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  } finally {
    canvas.width = canvas.height = 0
  }
}
