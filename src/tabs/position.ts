import type { BoardPosition, BoardStep, BoardUndo } from '../board/linkTypes'
import type { ShelfView } from '../shelf'
import type { TagFilter } from '../tags'

export type ScrollPosition = { top: number; item?: number; offset?: number }

export type ShelfPosition = {
  query: string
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

// Preserve the first visible card by ID. A change to the window width or
// the number of cards above it need not send the reader to a different row.
export function captureScroll(): ScrollPosition {
  const top = window.scrollY
  if (top > 0) {
    const inset = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
    for (const card of document.querySelectorAll<HTMLElement>('.material[data-itemid]')) {
      const rect = card.getBoundingClientRect()
      if (rect.bottom > inset && rect.top < innerHeight)
        return { top, item: Number(card.dataset.itemid), offset: rect.top - inset }
    }
  }
  return { top }
}
