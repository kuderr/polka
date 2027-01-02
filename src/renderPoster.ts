import type { RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

function fit(canvas: HTMLCanvasElement, width: number, height: number) {
  const scale = Math.min(1152 / Math.max(width, height), Math.sqrt(720000 / (width * height)))
  if (!(scale > 0 && Number.isFinite(scale) && Math.min(width, height) * scale >= 1))
    throw Error('Invalid dimensions')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  return scale
}

async function firstPage(canvas: HTMLCanvasElement, file: Blob, signal: AbortSignal) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  signal.throwIfAborted()
  const data = await file.arrayBuffer()
  signal.throwIfAborted()
  GlobalWorkerOptions.workerSrc = worker
  const task = getDocument({
    data,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: true,
    maxImageSize: 16000000,
    canvasMaxAreaInBytes: 32 * 1024 * 1024,
    verbosity: 0,
  })
  let render: RenderTask | undefined
  function cancel() {
    render?.cancel()
    void task.destroy().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const doc = await task.promise
    signal.throwIfAborted()
    const page = await doc.getPage(1)
    signal.throwIfAborted()
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: fit(canvas, width, height) })
    render = page.render({ canvas, viewport, annotationMode: 0 })
    await render.promise
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!signal.aborted) await task.destroy()
  }
}

function ready(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    function finish(e: Event) {
      video.removeEventListener(event, finish)
      video.removeEventListener('error', finish)
      signal.removeEventListener('abort', finish)
      if (e.type === event) resolve()
      else reject(Error('Video unavailable'))
    }
    video.addEventListener(event, finish)
    video.addEventListener('error', finish)
    signal.addEventListener('abort', finish)
  })
}

// Sample a small grid so a fade from black or blank title card doesn't win
// just because it's first. Keep the last frame for genuinely dark clips.
function blank(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas
  const { data } = ctx.getImageData(0, 0, width, height)
  let min = 255,
    max = 0
  for (let y = 1; y < 16; y++)
    for (let x = 1; x < 16; x++) {
      const i = 4 * (width * Math.floor((height * y) / 16) + Math.floor((width * x) / 16))
      const value = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  return max - min < 20
}

async function still(canvas: HTMLCanvasElement, file: Blob, type: string, signal: AbortSignal) {
  const video = document.createElement('video')
  video.defaultMuted = video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const url = URL.createObjectURL(file.slice(0, file.size, type))
  try {
    video.src = url
    await ready(video, 'loadedmetadata', signal)
    const { videoWidth: w, videoHeight: h, duration } = video
    if (w * h > 16000000 || !(duration > 0 && Number.isFinite(duration))) throw Error('Invalid video')
    fit(canvas, w, h)
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
    for (const fraction of [0.12, 0.45, 0.75]) {
      video.currentTime = Math.min(duration * fraction, 3600)
      if (video.seeking) await ready(video, 'seeked', signal)
      if (video.readyState < 2) await ready(video, 'loadeddata', signal)
      signal.throwIfAborted()
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      if (!blank(ctx)) break
    }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export async function renderPoster(file: Blob, type: string, signal: AbortSignal) {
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
    if (pdf) await firstPage(canvas, file, signal)
    else await still(canvas, file, type, signal)
    signal.throwIfAborted()
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  } finally {
    canvas.width = canvas.height = 0
  }
}
