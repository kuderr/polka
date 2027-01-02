import { useEffect, useRef } from 'react'
import { hasPreviewImage } from './imageMetrics'
import type { Shortcut } from './shortcuts'
import type { Panel, Show } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

function viewport() {
  const top = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
  const bottom = document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
  return { top, bottom }
}

// Virtual shelves mount extra rows above and below the visible ones. Start
// reading at the viewport, never at the beginning of that overscan window.
function visibleCard(backward: boolean) {
  const { top, bottom } = viewport()
  const cards = Array.from(document.querySelectorAll<HTMLElement>('.material[data-itemid]'))
  if (backward) cards.reverse()
  let partial = 0
  for (const card of cards) {
    const box = card.getBoundingClientRect()
    if (box.bottom <= top || box.top >= bottom) continue
    if (box.top >= top && box.bottom <= bottom) return Number(card.dataset.itemid)
    partial ||= Number(card.dataset.itemid)
  }
  return partial || Number(cards[0]?.dataset.itemid || 0)
}

export function focusedCard(target: EventTarget | null) {
  const card = target instanceof Element && target.closest<HTMLElement>('.material[data-itemid]')
  if (!card) return 0
  // Wheel or touch scrolling can leave focus on an off-screen card.
  const { top, bottom } = viewport()
  const box = card.getBoundingClientRect()
  return box.bottom > top && box.top < bottom ? Number(card.dataset.itemid) : 0
}

function following(ids: number[], current: number, picked: Set<number>) {
  if (!picked.has(current)) return current
  const index = ids.indexOf(current)
  for (let i = index + 1; i < ids.length; i++) if (!picked.has(ids[i])) return ids[i]
  for (let i = index - 1; i >= 0; i--) if (!picked.has(ids[i])) return ids[i]
  return 0
}

export function useShelfKeys(s: Store, shelf: Shelf, panel: Panel, show: Show) {
  const { ids, focusCard, isTrash } = shelf
  const generation = s.lib.generation ?? s.lib.identity
  const move = useRef<{ folders: Map<number, number>; current: number; next: number } | undefined>(undefined)

  useEffect(() => {
    move.current = undefined
  }, [generation, s.place, s.query, shelf.kind, shelf.mode])
  useEffect(() => {
    const pending = move.current
    if (!pending || panel?.type === 'move') return
    move.current = undefined
    if (panel) return
    // The existing folder picker also closes on Escape or a no-op. Advance
    // only after the library reflects a real move, even in All items.
    const changed = s.lib.items.some(
      (i) => pending.folders.has(i.id) && pending.folders.get(i.id) !== i.folder
    )
    const target = changed && pending.next ? pending.next : pending.current
    if (ids.includes(target)) focusCard(target)
  }, [panel, ids, s.lib.items, focusCard])

  return (e: KeyboardEvent, action: Shortcut | undefined) => {
    const previous = action === 'previousItem'
    const navigate = previous || action === 'nextItem'
    if (
      !ids.length ||
      (!navigate &&
        action !== 'openItem' &&
        action !== 'quickPreview' &&
        action !== 'shelfSelect' &&
        action !== 'shelfToday' &&
        (action !== 'tags' || !s.lib.tags) &&
        action !== 'shelfMove')
    )
      return false
    const active = focusedCard(e.target)
    if (action === 'quickPreview') {
      const item = active && shelf.grid[ids.indexOf(active)]
      if (!item || !hasPreviewImage(item)) return false
      e.preventDefault()
      show({ type: 'quickPreview', id: active, api: s.api, place: s.place, origin: document.activeElement })
      return true
    }
    if (navigate) {
      e.preventDefault()
      const index = ids.indexOf(active)
      const next =
        index < 0
          ? visibleCard(previous)
          : ids[Math.max(0, Math.min(ids.length - 1, index + (previous ? -1 : 1)))]
      if (next) focusCard(next)
      return true
    }
    if (action === 'openItem' || action === 'shelfSelect') {
      const id = active || visibleCard(false)
      if (!id) return false
      e.preventDefault()
      if (action === 'shelfSelect') {
        shelf.mark(id)
        s.target(id)
      } else show({ type: 'detail', id })
      return true
    }
    // A write requires an explicit selection or a focused card. Add to
    // Today without toggling or resetting an already completed step.
    if (isTrash || (!active && !s.selected.size)) return false
    const picked = s.selected.size ? s.selected : new Set([active])
    const targets = ids.filter((id) => picked.has(id))
    if (!targets.length) return false
    e.preventDefault()
    if (action === 'tags') {
      show({ type: 'tags', ids: targets })
      return true
    }
    const current = active || targets[0]
    const next = following(ids, current, picked)
    if (action === 'shelfMove') {
      const folders = new Map(shelf.grid.filter((i) => picked.has(i.id)).map((i) => [i.id, i.folder]))
      move.current = { folders, current, next }
      show({ type: 'move', ids: targets })
    } else {
      void s.addPlan(targets).then((saved) => {
        const latest = s.latest()
        if (
          saved &&
          next &&
          document.activeElement === e.target &&
          generation === (latest.generation ?? latest.identity)
        )
          focusCard(next)
      })
    }
    return true
  }
}
