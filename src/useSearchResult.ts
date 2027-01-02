import { useLayoutEffect, useRef, useState } from 'react'
import { captureDialogOrigin, isDialogFocusTarget } from '@/components/ui/dialog'
import type { Panel } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

const tile = (id: number) =>
  document.querySelector<HTMLElement>(`.material[data-itemid="${id}"] .material-body`)

function capture(panel: Panel, s: Store, shelf: Shelf) {
  if (panel?.type !== 'detail' || panel.anchor || !s.query.trim()) return
  const index = shelf.ids.indexOf(panel.id)
  if (index < 0) return
  const button = tile(panel.id)
  return {
    api: s.api,
    query: s.query,
    place: s.place,
    mode: shelf.mode,
    id: panel.id,
    index,
    version: shelf.grid[index].updated,
    selected: s.selected,
    origin: captureDialogOrigin(),
    top: button?.getBoundingClientRect().top,
    seeking: false,
  }
}

// Keep the entry point across loading, retry, nested actions and virtual row
// replacement. Dialog handles a surviving trigger. Repair a lost anchor only
// after the final portal has released its focus and the shelf has settled.
export function useSearchResult(panel: Panel, active: Panel, s: Store, shelf: Shelf) {
  const [saved, save] = useState<ReturnType<typeof capture>>()
  // A result may first open in a preview. Capture the first full card in
  // the dialog stack, even if the user browsed to it from another image.
  // Nested actions and linked cards must keep that original return point.
  const enteredCard = useRef(false)
  const selectionAtClose = useRef(s.selected)
  useLayoutEffect(() => {
    if (!panel) {
      enteredCard.current = false
      selectionAtClose.current = s.selected
    } else if (!enteredCard.current && panel.type === 'detail') {
      enteredCard.current = true
      save(capture(panel, s, shelf))
    }
  }, [panel])
  const same =
    saved &&
    saved.api === s.api &&
    saved.place === s.place &&
    saved.query === s.query &&
    saved.mode === shelf.mode
  useLayoutEffect(() => {
    if (!saved) return
    if (!same) {
      save(undefined)
      return
    }
    if (active || shelf.searchPending || (saved.seeking && s.targetItem)) return
    save(undefined)
    // Focus can reach the shelf before the outgoing dialog releases its
    // portal. A new selection (including Escape) supersedes this return.
    if (!saved.seeking && s.selected !== selectionAtClose.current) return
    if (shelf.searchError || document.querySelector('[role=dialog][data-state=open]')) return
    const focused = document.activeElement
    const remains = shelf.ids.includes(saved.id)
    const id = remains ? saved.id : shelf.ids[Math.min(saved.index, shelf.ids.length - 1)]
    const button = tile(id)
    if (focused && focused !== document.body && focused !== saved.origin && focused !== button) return
    if (!saved.seeking && saved.selected.size && s.selected !== saved.selected)
      s.select(new Set(shelf.ids.filter((id) => saved.selected.has(id))))
    if (!button && id && !saved.seeking && !isDialogFocusTarget(saved.origin)) {
      // Let the existing virtual window materialize the result. Its normal
      // keyboard target is centered, so restore the exact inset after the jump.
      save({ ...saved, seeking: true })
      s.target(id)
      return
    }
    if (remains && saved.top !== undefined && button) {
      const shift = button.getBoundingClientRect().top - saved.top
      if (Math.abs(shift) > 1) window.scrollBy({ top: shift, behavior: 'instant' })
    }
    if (isDialogFocusTarget(saved.origin)) {
      if (focused !== saved.origin) saved.origin.focus({ preventScroll: true })
      return
    }
    if (button) button.focus({ preventScroll: true })
    else document.querySelector<HTMLInputElement>('.quick-search input')?.focus({ preventScroll: true })
  })
  if (!same || panel?.type !== 'detail' || saved.id !== panel.id) return
  return { query: saved.query, version: saved.version }
}
