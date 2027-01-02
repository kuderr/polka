import type { Api } from './api'
import type { Item } from './model'
import { mediaType } from './mediaType.ts'
import { maxText, textFormat } from './structured/fileText.ts'

// A poster is only a local rendering of an attachment, never the saved cover.
// The import limit is 128 MiB. Never automatically read more than 32 MiB.
export const posterBudget = 32 * 1024 * 1024
const audioBudget = 4 * 1024 * 1024

export type DocumentFormat = NonNullable<ReturnType<typeof textFormat>> | 'pptx' | 'docx' | 'xlsx'
export type Poster = { hash: string; size: number } & (
  { type: string; id?: never } | { type: DocumentFormat; id: number }
)
function posterKey(file: Poster) {
  return file.type + '/' + file.hash + '/' + (file.id ?? '')
}

export function filePoster(item: Item, target: 'thumbnail' | 'card' = 'thumbnail'): Poster | undefined {
  if (
    item.kind !== 'file' ||
    item.cover ||
    !item.attachment ||
    item.state === 'missing' ||
    !(item.size > 0 && item.size <= 128 * 1024 * 1024)
  )
    return
  const ext = item.filename.split('.').pop()?.toLowerCase() || ''
  const source = { hash: item.attachment, size: item.size }
  const type = ext === 'pdf' ? 'application/pdf' : mediaType(ext)
  // Keep the open action in a card without spending a poster slot on a
  // large recording in the grid, filmstrip or reference window.
  if (target === 'thumbnail' && type.startsWith('audio/') && item.size > audioBudget) return
  if (type) return { ...source, type }
  if (item.trashed || !(item.id > 0)) return
  if (ext === 'pptx' || ext === 'docx' || ext === 'xlsx') {
    if (item.size <= 64 * 1024 * 1024) return { ...source, id: item.id, type: ext }
    return
  }
  const format = textFormat(item.filename)
  if (format && item.size <= maxText) return { ...source, id: item.id, type: format }
}

type Receive = (image: Blob | null) => void
type Job = {
  file: Poster
  key: string
  listeners: Set<Receive>
  controller?: AbortController
}
type Result = { image: Blob | null; expires: number }

// Each API client belongs to one connection and one library generation. Never
// let an identical hash reuse data or work after a library switch.
const queues = new WeakMap<Api, PosterQueue>()
async function load(api: Api, file: Poster, signal: AbortSignal) {
  if (file.id !== undefined) {
    const { documentPoster } = await import('./documentPoster')
    signal.throwIfAborted()
    return documentPoster(api, file, signal)
  }
  const { type, hash, size } = file
  if (type.startsWith('audio/')) {
    if (size > audioBudget || typeof OfflineAudioContext === 'undefined') return null
    const { audioPoster } = await import('./audioPoster')
    signal.throwIfAborted()
    const blob = await api.media(hash, signal)
    if (blob.size !== size) return null
    return audioPoster(blob, type, signal)
  }
  if (type !== 'application/pdf' && !document.createElement('video').canPlayType(type)) return null
  const { renderPoster } = await import('./renderPoster')
  signal.throwIfAborted()
  if (size > posterBudget) {
    // Serve only the pieces needed by a decoder. Charge every request,
    // including duplicates, against the same per-poster transfer budget.
    let remaining = posterBudget,
      requests = 0
    const read = async (start: number, end: number, abort: AbortSignal) => {
      abort.throwIfAborted()
      remaining -= end - start
      if (remaining < 0 || ++requests > 64) throw Error('Poster budget exceeded')
      return api.mediaRange(hash, { start, end, size }, abort)
    }
    const head = await read(0, type === 'application/pdf' ? 512 * 1024 : 8 * 1024 * 1024, signal)
    return renderPoster(head, type, signal, { size, read })
  }
  const blob = await api.media(hash, signal)
  if (blob.size === 0 || blob.size > posterBudget || signal.aborted) return null
  return renderPoster(blob, type, signal)
}

function queue(api: Api) {
  let current = queues.get(api)
  if (!current) {
    current = new PosterQueue((file, signal) => load(api, file, signal))
    queues.set(api, current)
  }
  return current
}

export function cachedPoster(api: Api, file: Poster) {
  return queues.get(api)?.cached(file)
}

export function requestPoster(api: Api, file: Poster, signal: AbortSignal, priority = false) {
  return queue(api).request(file, signal, priority)
}

export function pausePosters(api: Api) {
  return queue(api).pause()
}

type Renderer = (file: Poster, signal: AbortSignal) => Promise<Blob | null>

export class PosterQueue {
  private cache = new Map<string, Result>()
  private bytes = 0
  private jobs = new Map<string, Job>()
  private waiting = new Set<Job>()
  private active = 0
  private readers = 0
  private large = false
  private render: Renderer

  constructor(render: Renderer) {
    this.render = render
  }

  cached(file: Poster) {
    return this.cache.get(posterKey(file))?.image
  }

  request(file: Poster, signal: AbortSignal, priority = false): Promise<Blob | null> {
    if (signal.aborted) return Promise.resolve(null)
    const key = posterKey(file)
    const hit = this.cache.get(key)
    if (hit && hit.expires > Date.now()) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      return Promise.resolve(hit.image)
    }
    const job: Job = this.jobs.get(key) ?? { file, key, listeners: new Set() }
    this.jobs.set(key, job)
    return new Promise((resolve) => {
      const receive = (image: Blob | null) => {
        signal.removeEventListener('abort', cancel)
        resolve(image)
      }
      const cancel = () => {
        job.listeners.delete(receive)
        if (!job.listeners.size) {
          this.jobs.delete(key)
          this.waiting.delete(job)
          job.controller?.abort()
        }
        receive(null)
      }
      job.listeners.add(receive)
      signal.addEventListener('abort', cancel, { once: true })
      if (!job.controller) {
        if (priority) this.waiting = new Set([job, ...this.waiting])
        else this.waiting.add(job)
        this.pump()
      }
    })
  }

  // Opening a reader has priority over background requests and PDF workers.
  pause() {
    this.readers++
    for (const job of this.jobs.values()) {
      if (!job.controller) continue
      job.controller.abort()
      job.controller = undefined
      this.waiting.add(job)
    }
    return () => {
      this.readers--
      this.pump()
    }
  }

  private pump() {
    while (!this.readers && !this.large && this.active < 2) {
      const job = this.waiting.values().next().value
      if (!job) return
      const large = job.file.size > posterBudget
      if (large && this.active) return
      this.large = large
      this.waiting.delete(job)
      this.active++
      void this.run(job).finally(() => {
        this.active--
        this.large = false
        this.pump()
      })
    }
  }

  private async run(job: Job) {
    const controller = (job.controller = new AbortController())
    const { signal } = controller
    const timer = setTimeout(() => controller.abort(), 12000)
    let image: Blob | null = null
    try {
      image = await this.render(job.file, signal)
      if (signal.aborted) image = null
    } catch {
      // Broken, protected, unavailable and unsupported media keep their file icon.
    } finally {
      clearTimeout(timer)
    }
    if (!job.listeners.size || job.controller !== controller) return
    this.jobs.delete(job.key)
    this.cache.delete(job.key)
    this.cache.set(job.key, { image, expires: image ? Infinity : Date.now() + 30000 })
    this.bytes += image?.size ?? 0
    while (this.cache.size > 64 || this.bytes > 8 * 1024 * 1024) {
      const [old, result] = this.cache.entries().next().value!
      this.cache.delete(old)
      this.bytes -= result.image?.size ?? 0
    }
    for (const receive of job.listeners) receive(image)
  }
}
