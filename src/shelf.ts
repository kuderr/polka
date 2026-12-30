import type { Item, Place } from './model'

export const dragKey = 'application/x-polka-items'
export const sortNames = {
  manual: 'Вручную',
  recent: 'Сначала новые',
  old: 'Сначала старые',
  updated: 'По изменению',
  title: 'По названию',
  reverse: 'От Я до А',
  kind: 'По типу',
  size: 'По размеру',
}
export type Sort = keyof typeof sortNames
export type ShelfView = 'grid' | 'list' | 'board'
export const scopeOf = (p: Place) => (p.type === 'folder' ? p.id : p.type === 'inbox' ? -1 : 0)
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })
export function ordered(items: Item[], sort: Sort, order: number[] = []): Item[] {
  const title = (a: Item, b: Item) => collator.compare(a.title, b.title)
  const recent = (a: Item, b: Item) => b.created - a.created || b.id - a.id
  switch (sort) {
    case 'manual': {
      // Cards saved since the last arrangement stay visible at the top.
      const rank = new Map(order.map((n, k) => [n, k]))
      return items.sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1) || recent(a, b))
    }
    case 'title':
      return items.sort(title)
    case 'reverse':
      return items.sort((a, b) => title(b, a))
    case 'old':
      return items.sort((a, b) => recent(b, a))
    case 'updated':
      return items.sort((a, b) => b.updated - a.updated || recent(a, b))
    case 'kind':
      return items.sort((a, b) => a.kind.localeCompare(b.kind) || title(a, b))
    case 'size':
      return items.sort((a, b) => b.size - a.size || recent(a, b))
    default:
      return items.sort(recent)
  }
}
// A drag keeps the visible order of a group regardless of the order of selection.
export function rearrange(ids: number[], moving: number[], target: number, after: boolean) {
  const chosen = new Set(moving)
  if (chosen.has(target) || !ids.includes(target)) return ids
  const bundle = ids.filter((id) => chosen.has(id))
  if (!bundle.length) return ids
  const next = ids.filter((id) => !chosen.has(id))
  const index = next.indexOf(target) + Number(after)
  const result = next.slice(0, index).concat(bundle, next.slice(index))
  return result.every((id, i) => id === ids[i]) ? ids : result
}
export function range(ids: number[], anchor: number, focus: number, include: Iterable<number> = []) {
  const a = ids.indexOf(anchor),
    b = ids.indexOf(focus)
  const next = new Set(include)
  if (a < 0 || b < 0) next.add(focus)
  else for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(ids[i])
  return next
}
export function dragIds(data: DataTransfer) {
  const raw = data.getData(dragKey)
  return /^\d+(,\d+)*$/.test(raw) ? raw.split(',').map(Number) : []
}
const dates = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' })
export const shortDate = (time: number) =>
  dates.format(time).replace(/\.? \d{4} г\.$/, (v) => ' ' + v.match(/\d{4}/)?.[0])
export const fullDate = (time: number) =>
  new Date(time).toLocaleString('ru', { dateStyle: 'long', timeStyle: 'short' })
