import type { BoardPosition, BoardStep, BoardUndo } from '../board/linkTypes'
import type { ShelfView } from '../shelf'
import type { TagFilter } from '../tags'
import type { SearchScope } from '../folderView'

export type ScrollPosition = { top: number; item?: number; offset?: number }

export type ShelfPosition = {
  query: string
  searchPreference?: Exclude<SearchScope, 'trash'>
  kind: string
  filter: TagFilter
  selected: Set<number>
  hidden?: Set<number>
  view: Exclude<ShelfView, 'board'>
  scroll: ScrollPosition
}

export type TabPosition = {
  shelf?: ShelfPosition
  position?: BoardPosition
  steps?: BoardStep[]
  undo?: BoardUndo
}

// When cards are inserted above a grid, the first column can change on
// every visit. Anchor a visible selection by ID, falling back to the first
// visible card when the selected item is off screen.
export function captureScroll(): ScrollPosition {
  const top = window.scrollY
  if (top <= 0) return { top }
  const inset = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
  let first: ScrollPosition | undefined
  for (const card of document.querySelectorAll<HTMLElement>('.material[data-itemid]')) {
    const selected = card.classList.contains('selected')
    if (first && !selected) continue
    const rect = card.getBoundingClientRect()
    if (rect.bottom <= inset || rect.top >= innerHeight) continue
    const position = { top, item: Number(card.dataset.itemid), offset: rect.top - inset }
    if (selected) return position
    first = position
  }
  return first ?? { top }
}
