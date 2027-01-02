import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isEditable } from './model'
import { resolveShortcut, useShortcuts } from './shortcuts'
import type { CardTarget, Show } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

const sidebarKey = 'polka.card.info'
function defaultInfo() {
  try {
    return localStorage.getItem(sidebarKey) !== 'hidden'
  } catch {
    return true
  }
}

function composing(e: KeyboardEvent) {
  return (
    e.isComposing ||
    e.keyCode === 229 ||
    e.key === 'Process' ||
    e.key === 'Dead' ||
    e.getModifierState?.('AltGraph')
  )
}

type Props = Omit<CardTarget, 'type' | 'reader'> & {
  s: Store
  shelf: Shelf
  show: Show
  enabled: boolean
  removed: boolean
  sideHit?: number
}

export function useCardBrowser({
  s,
  shelf,
  show,
  board,
  anchor,
  focusOrigin,
  id,
  enabled,
  removed,
  sideHit,
}: Props) {
  const [info, setInfo] = useState(defaultInfo)
  // Seeing a search hit in a task or link should not change the default
  // chosen for the next card.
  useLayoutEffect(() => {
    if (sideHit !== undefined) setInfo(true)
  }, [sideHit])
  const pane = useRef<HTMLDivElement>(null)
  const readingOffset = useRef<number | null>(null)
  useLayoutEffect(() => {
    const view = pane.current?.querySelector<HTMLElement>(
      '.detail-combined > [data-slot=scroll-area-viewport]'
    )
    if (readingOffset.current === null || !view?.clientHeight) return
    if (info) {
      // On phones both columns share a scroller. Bring the details into
      // view immediately and keep the reader's place for the way back.
      const details = view.querySelector<HTMLElement>('.card-properties')
      if (details && details.getBoundingClientRect().bottom > view.getBoundingClientRect().bottom)
        details.scrollIntoView({ block: 'start', behavior: 'instant' })
    } else {
      view.scrollTop = readingOffset.current
      readingOffset.current = null
    }
  }, [info])
  function toggle() {
    if (!info) {
      const view = pane.current?.querySelector<HTMLElement>(
        '.detail-combined > [data-slot=scroll-area-viewport]'
      )
      readingOffset.current = view?.clientHeight ? view.scrollTop : null
    }
    setInfo(!info)
    try {
      localStorage.setItem(sidebarKey, info ? 'hidden' : 'shown')
    } catch {
      // The panel remains usable in storage-restricted browser windows.
    }
  }

  const doc = s.activeBoardDocument.current
  const file = board && doc?.key === board.key ? doc.file : undefined
  const current = board
    ? shelf.onBoard &&
      file &&
      file.id === shelf.activeBoard &&
      (!file.id || shelf.boards.some((b) => b.id === file.id && b.version <= file.version))
    : !shelf.onBoard && !anchor && !shelf.isTrash
  const items = useMemo(() => {
    if (!current) return []
    return board ? board.items(s.lib.items, s.lib.tags) : shelf.grid
  }, [board, current, s.lib.items, s.lib.tags, shelf.grid])
  const index = useMemo(() => items.findIndex((it) => it.id === id), [items, id])
  const previous = useRef(-1)
  useLayoutEffect(() => {
    if (index >= 0) previous.current = index
    if (!removed || previous.current < 0) return
    // If another client trashes this card, return to its surviving
    // neighbor. Never transfer an operation to that neighbor.
    show(null)
    const next = items[Math.min(previous.current, items.length - 1)]
    if (next && !board) shelf.focusCard(next.id)
  }, [removed, index, items, board, shelf, show])
  const active = enabled && index >= 0
  const mark = active && !board ? () => shelf.mark(id) : undefined

  // A previously assigned I can already navigate, select or edit this card.
  // Show the details hint only when the card would actually handle that key.
  const keys = useShortcuts()
  const infoKey =
    enabled && ![keys.editCard, keys.previousItem, keys.nextItem, mark && keys.shelfSelect].includes('KeyI')
      ? 'I'
      : undefined

  // Keep the original board focus, even if the destination block belongs
  // to a different folder. Copy and export must use the destination node.
  function go(to: number) {
    if (!active || to === index) return
    const next = items[to]
    if (!next) return
    const node = board?.blocks.get(next.id)
    show({
      type: 'detail',
      id: next.id,
      browsed: true,
      board,
      anchor: node && file ? { board: file.id, node } : undefined,
      focusOrigin: board
        ? focusOrigin
        : document.querySelector<HTMLElement>('.material[data-itemid="' + next.id + '"] .material-body'),
    })
  }

  function onKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>) {
    const e = event.nativeEvent
    if (
      !enabled ||
      e.defaultPrevented ||
      composing(e) ||
      isEditable(e.target) ||
      !(e.target instanceof Element) ||
      !event.currentTarget.contains(e.target) ||
      e.target.closest('[role=menu],[role=slider],[role=tablist],audio,video,[data-slot=popover-content]') ||
      document.querySelector(
        '[data-state=open]:is([role=menu],[role=alertdialog],[data-slot=popover-content])'
      )
    )
      return
    const command = resolveShortcut(e)
    if (command === 'editCard') return
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
    const space = plain && e.code === 'Space'
    if (space && e.target.closest('button,a,[role=button],[role=checkbox]')) return
    if (command === 'previousItem' || (plain && e.code === 'ArrowLeft')) go(index - 1)
    else if (command === 'nextItem' || (plain && e.code === 'ArrowRight')) go(index + 1)
    else if (mark && (space || command === 'shelfSelect')) {
      if (!e.repeat) mark()
    } else if (infoKey && plain && e.code === 'KeyI') {
      if (!e.repeat) toggle()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const touch = useRef<{ x: number; y: number } | null>(null)
  const swipe = {
    onTouchStart(e: React.TouchEvent) {
      const t = e.touches[0]
      touch.current =
        active &&
        e.touches.length === 1 &&
        !isEditable(e.target) &&
        !(e.target instanceof Element && e.target.closest('a,button:not(.card-cover),pre,table,video,audio'))
          ? { x: t.clientX, y: t.clientY }
          : null
    },
    onTouchCancel() {
      touch.current = null
    },
    onTouchEnd(e: React.TouchEvent) {
      const from = touch.current
      touch.current = null
      if (!from || e.touches?.length || e.changedTouches.length !== 1 || !window.getSelection()?.isCollapsed)
        return
      const t = e.changedTouches[0]
      const dx = t.clientX - from.x
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(t.clientY - from.y) * 1.6) return
      if (e.cancelable) e.preventDefault()
      go(index + (dx > 0 ? -1 : 1))
    },
  }

  return {
    pane,
    info,
    infoKey,
    toggle,
    active,
    items,
    index,
    go,
    mark,
    swipe,
    onKeyDownCapture,
    onEscapeKeyDown(e: KeyboardEvent) {
      if (composing(e)) e.preventDefault()
    },
  }
}
