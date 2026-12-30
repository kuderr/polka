import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { imageHash, loadImage } from '../ImageViewer'
import type { Api } from '../api'
import type { Item } from '../model'
import { needsDetail, rasterSize } from './raster'

export function original(item: Item) {
  const hash = imageHash(item)
  // An older replacement cover may have only its thumbnail. Never show the
  // original attachment behind a different, manually chosen cover.
  if (!item.cover || !hash || hash === item.cover || (!item.originalCover && (item.manual ?? 0) & 2)) return
  return hash
}

export async function detailedImage(
  api: Api,
  item: Item,
  preview: HTMLImageElement,
  exporting: boolean,
  abort = new AbortController()
) {
  const hash = original(item)
  const budget = exporting ? 24 : 12
  const maxBytes = budget * 1024 * 1024
  if (!hash || (!item.originalCover && item.size > maxBytes)) return
  const timeout = window.setTimeout(() => abort.abort(), 6500)
  let url = ''
  try {
    const { blob, extension } = await loadImage(api, hash, abort.signal)
    if (blob.size > maxBytes || abort.signal.aborted) return
    const header = new Uint8Array(await blob.slice(0, 512 * 1024).arrayBuffer())
    const size = rasterSize(header, extension)
    if (!size || size.w <= 0 || size.h <= 0 || size.w * size.h > budget * 1e6 || abort.signal.aborted) return
    const scale = size.w / preview.naturalWidth
    if (scale < 1.05 || Math.abs((scale * preview.naturalHeight) / size.h - 1) > 0.02) return
    const image = new Image()
    image.draggable = false
    image.alt = ''
    image.src = url = URL.createObjectURL(blob)
    await image.decode()
    if (abort.signal.aborted || image.naturalWidth !== size.w || image.naturalHeight !== size.h) return
    return image
  } catch {
    // The existing preview remains visible even if the original is unavailable.
  } finally {
    window.clearTimeout(timeout)
    if (url) URL.revokeObjectURL(url)
  }
}

// Inspect only after movement settles. No zoom subscriptions on individual
// nodes, and at most two enlarged originals retained for the active viewport.
export function useImageDetails(
  surface: RefObject<HTMLElement | null>,
  api: Api,
  items: ReadonlyMap<number, Item>,
  revision: number
) {
  const active = useRef(new Map<HTMLElement, AbortController>())
  const timer = useRef<number>(undefined)
  const schedule = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const root = surface.current
      if (!root) return
      const view = root.getBoundingClientRect()
      const density = Math.min(2, window.devicePixelRatio || 1)
      const candidates = []
      for (const layer of root.querySelectorAll<HTMLElement>('.board-detail')) {
        const thumb = layer.parentElement?.querySelector<HTMLImageElement>('.preview .remote')
        if (!thumb || (thumb.naturalWidth < 780 && thumb.naturalHeight < 620)) continue
        const box = layer.getBoundingClientRect()
        if (!needsDetail(box.width * density, box.height * density, thumb)) continue
        const w = Math.min(view.right, box.right) - Math.max(view.left, box.left)
        const h = Math.min(view.bottom, box.bottom) - Math.max(view.top, box.top)
        const item = items.get(Number(layer.dataset.item))
        if (w > 0 && h > 0 && item) candidates.push({ layer, thumb, item, area: w * h })
      }
      const visible = candidates.sort((a, b) => b.area - a.area).slice(0, 2)
      for (const [layer, abort] of active.current) {
        if (visible.some((c) => c.layer === layer)) continue
        abort.abort()
        layer.replaceChildren()
        active.current.delete(layer)
      }
      for (const { layer, thumb, item } of visible) {
        if (active.current.has(layer)) continue
        const abort = new AbortController()
        active.current.set(layer, abort)
        void detailedImage(api, item, thumb, false, abort).then((image) => {
          if (image && !abort.signal.aborted && layer.isConnected) {
            image.style.setProperty('--image-ratio', String(image.naturalWidth / image.naturalHeight))
            layer.replaceChildren(image)
          }
        })
      }
    }, 180)
  }, [api, items, surface])
  useEffect(() => {
    schedule()
    return () => window.clearTimeout(timer.current)
  }, [schedule, revision])
  useEffect(() => {
    const entries = active.current
    return () => {
      for (const [layer, abort] of entries) {
        abort.abort()
        layer.replaceChildren()
      }
      entries.clear()
    }
  }, [api])
  return schedule
}
