import { imageOnly } from '../imageMetrics.ts'
import { source, type Item } from '../model.ts'
import { round } from './scene.ts'

// Keep the same space for a caption in the layout, the resizer and the PNG.
// The filename is still available in the picker and in the card's details.
export function boardCaption(item: Item) {
  if (imageOnly(item)) return { photo: true, title: '', detail: '', height: 0 }
  if (item.kind !== 'image' || !item.cover || item.trashed)
    return { photo: false, title: item.title, detail: source(item), height: 66 }
  const title = item.title.trim() === item.filename.trim() ? '' : item.title.trim()
  const detail = item.body.trim() || item.description.trim() || item.url
  return { photo: true, title, detail, height: title && detail ? 50 : 30 }
}

// A near-constant area keeps mixed portrait and landscape selections balanced.
export function imageSize(ratio: number, caption: number) {
  const w = Math.min(340, 340 * ratio, 248 * Math.sqrt(ratio))
  return { w: Math.max(1, round(w)), h: Math.max(1, round(w / ratio)) + caption }
}

export function fitImage(w: number, h: number, ratio: number) {
  const width = Math.min(w, h * ratio)
  return { w: width, h: width / ratio }
}
