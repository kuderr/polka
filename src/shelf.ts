import { tr, language } from './i18n.ts'
import type { Item, Place } from './model'

export const sortNames = {
  get manual() {
    return tr('Вручную')
  },
  get recent() {
    return tr('Сначала новые')
  },
  get old() {
    return tr('Сначала старые')
  },
  get updated() {
    return tr('По изменению')
  },
  get title() {
    return tr('По названию')
  },
  get reverse() {
    return tr('От Я до А')
  },
  get kind() {
    return tr('По типу')
  },
  get size() {
    return tr('По размеру')
  },
}
export type Sort = keyof typeof sortNames
// The toolbar, shortcut list and desktop number keys share this order.
export const viewNames = {
  get grid() {
    return tr('Полка')
  },
  get gallery() {
    return tr('Галерея')
  },
  get list() {
    return tr('Список')
  },
  get board() {
    return tr('Доска')
  },
}
export type ShelfView = keyof typeof viewNames
export const shelfViews = Object.keys(viewNames) as ShelfView[]
export const scopeOf = (p: Place) => (p.type === 'folder' ? p.id : p.type === 'inbox' ? -1 : 0)
let activeLocale = language()
let collator = new Intl.Collator(activeLocale, { numeric: true, sensitivity: 'base' })
export function ordered(items: Item[], sort: Sort, order: number[] = []): Item[] {
  if (activeLocale !== language()) {
    activeLocale = language()
    collator = new Intl.Collator(activeLocale, { numeric: true, sensitivity: 'base' })
  }
  const title = (a: Item, b: Item) => collator.compare(a.title, b.title)
  const recent = (a: Item, b: Item) => b.created - a.created || b.id - a.id
  switch (sort) {
    case 'manual': {
      // Cards saved since the last arrangement stay visible at the top.
      const rank = new Map<number, number>()
      for (let k = 0; k < order.length; k++) rank.set(order[k], k)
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
// Reuse the two formatters across rows and rerenders. Creating them for each
// tooltip is considerably slower than formatting the dates themselves.
function createDates() {
  const locale = language()
  return {
    locale,
    short: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
    full: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }),
  }
}
let formatter = createDates()
// A long-lived window can cross a time zone boundary without changing
// languages. Refresh both row formatters when checking the calendar.
export function calendarZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  if (formatter.short.resolvedOptions().timeZone !== zone) formatter = createDates()
  return zone
}
function dates() {
  if (formatter.locale !== language()) formatter = createDates()
  return formatter
}
export const shortDate = (time: number) =>
  dates()
    .short.format(time)
    .replace(/\.? (\d{4}) г\.$/, ' $1')
export const fullDate = (time: number) => dates().full.format(time)
