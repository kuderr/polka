import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, CirclePlay, ClipboardList, FileText, History, ListX, Presentation } from 'lucide-react'
import { toast } from 'sonner'
import { quickMode } from './api'
import { tr } from './i18n.ts'
import { type Library, type Place } from './model'
import {
  bookmarks,
  clearBookmarks,
  positionFor,
  pruneBookmarks,
  readingChanged,
  readingKey,
  type Bookmark,
} from './readingPosition'
import { positionLabel } from './Reader'
import { Menu, type Panel, type Show } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'

// Keep references only. Titles, folders and study progress always come from the live library.
type Mark =
  | { type: 'card'; id: number; board?: number; plan?: number; all?: boolean }
  | { type: 'plan'; id: number; item: number }
  | { type: 'board'; id: number }

const valid = (id: number) => Number.isSafeInteger(id) && id > 0
function read(key: string): Mark[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(data)) return []
    const entries: Mark[] = []
    for (const ref of data.slice(0, 3)) {
      if (!valid(ref?.id)) continue
      const { type, id } = ref
      if (type === 'board') entries.push({ type, id })
      if (type === 'plan' && valid(ref.item)) entries.push({ type, id, item: ref.item })
      if (type === 'card')
        entries.push({
          type,
          id,
          board: valid(ref.board) ? ref.board : undefined,
          plan: valid(ref.plan) ? ref.plan : undefined,
          all: ref.all === true || undefined,
        })
    }
    return entries
  } catch {
    return []
  }
}

function resolve(lib: Library, ref: Mark) {
  if (ref.type === 'board') {
    const board = lib.boards?.find((b) => b.id === ref.id)
    if (board) return { ref, title: board.name, context: tr('Доска'), board }
  } else if (ref.type === 'plan') {
    const plan = lib.plans.find((p) => p.id === ref.id)
    if (!plan) return
    const steps = lib.steps.filter((step) => step.plan === ref.id && !step.done)
    if (!steps.length) return
    const active = steps.find((step) => step.item === ref.item)
    let item = active && lib.items.find((i) => i.id === ref.item && !i.trashed)
    if (!item) {
      // Another window may have completed the saved step or moved its card to Trash.
      const positions = new Map(steps.map((step, index) => [step.item, index]))
      let first = steps.length
      for (const candidate of lib.items) {
        const index = positions.get(candidate.id)
        if (index !== undefined && index < first && !candidate.trashed) {
          first = index
          item = candidate
          if (!index) break
        }
      }
    }
    if (item) return { ref: { ...ref, item: item.id }, title: item.title, context: plan.name }
  } else {
    const item = lib.items.find((i) => i.id === ref.id && !i.trashed)
    if (item) return { ref, title: item.title, context: tr('Карточка'), item }
  }
}

export function useResume(s: Store, shelf: Shelf, panel: Panel, show: Show) {
  const { lib, place } = s
  // The process instance changes on restart. A generation changes only when
  // the underlying collection is replaced, even if its UI identity survives.
  const key = !quickMode && lib.identity ? 'polka.resume.' + (lib.generation ?? lib.identity) : ''
  const files = key ? readingKey(lib) : ''
  const [positions, setPositions] = useState<{ key: string; entries: Bookmark[] }>()
  useEffect(() => {
    if (!files) return
    const load = (event?: Event) => {
      if (event instanceof StorageEvent && event.key && event.key !== files) return
      setPositions({ key: files, entries: bookmarks(files) })
    }
    load()
    window.addEventListener('storage', load)
    window.addEventListener(readingChanged, load)
    return () => {
      window.removeEventListener('storage', load)
      window.removeEventListener(readingChanged, load)
    }
  }, [files])
  useEffect(() => {
    pruneBookmarks(files, lib.items)
  }, [files, lib.items])
  const board = shelf.activeBoard
  const plan = place.type === 'plan' && !s.query ? place.id : 0
  const card = panel?.type === 'detail' ? panel.id : 0
  const previous = useRef({ key: '', board: 0, card: 0 })
  const [history, setHistory] = useState<{ key: string; entries: Mark[] }>()
  useEffect(() => {
    if (!key) return
    const load = (e?: StorageEvent) => {
      if (!e || !e.key || e.key === key) setHistory({ key, entries: read(key) })
    }
    load()
    window.addEventListener('storage', load)
    return () => window.removeEventListener('storage', load)
  }, [key])
  const write = useCallback(
    (entries: Mark[]) => {
      if (!key || previous.current.key !== key) return
      let saved = true
      try {
        if (entries.length) localStorage.setItem(key, JSON.stringify(entries))
        else localStorage.removeItem(key)
      } catch {
        // Navigation still works if browser storage is full.
        saved = false
      }
      setHistory({ key, entries })
      return saved
    },
    [key]
  )
  const record = useCallback(
    (ref: Mark) => {
      if (!key || previous.current.key !== key) return
      const others = read(key).filter((r) => r.type !== ref.type || r.id !== ref.id)
      write([ref, ...others.slice(0, 2)])
    },
    [key, write]
  )
  const onCurrent = useCallback(
    (item: number) => {
      if (plan && !previous.current.card) record({ type: 'plan', id: plan, item })
    },
    [record, plan]
  )

  useEffect(() => {
    const last = previous.current
    previous.current = { key, board, card }
    // Merely restoring the startup location must not displace a previous choice.
    if (!key || last.key !== key) return
    if (card && card !== last.card && place.type !== 'trash')
      record({
        type: 'card',
        id: card,
        board: board || undefined,
        plan: plan || undefined,
        all: place.type === 'all' || undefined,
      })
    else if (board && board !== last.board && (!last.board || lib.boards?.some((b) => b.id === last.board)))
      record({ type: 'board', id: board })
  }, [key, board, card, place.type, plan, record, lib.boards])

  const entries = useMemo(() => {
    if (history?.key !== key) return []
    return history.entries.map((ref) => resolve(lib, ref)).filter((e) => !!e)
  }, [history, lib, key])
  useEffect(() => {
    if (history?.key !== key) return
    const active = entries.map((e) => e.ref)
    // Completing a step can select its successor in this same commit. Don't
    // overwrite that newer choice with a fallback from the previous render.
    const snapshot = JSON.stringify(history.entries)
    if (JSON.stringify(active) !== snapshot && JSON.stringify(read(key)) === snapshot) write(active)
  }, [entries, history, key, write])

  const recent = useMemo(() => {
    const saved = positions?.key === files ? positions.entries : []
    // When all three destinations have gone away, keep the remaining files
    // reachable along with the command that clears their reading positions.
    const active = entries.length
      ? entries
      : saved
          .slice(0, 3)
          .map(({ id }) => resolve(lib, { type: 'card', id }))
          .filter((e) => !!e)
          .filter((e) => e.item && positionFor(saved, e.item))
    return active.map((e) => ({ ...e, position: e.item && positionFor(saved, e.item) }))
  }, [entries, files, positions, lib])

  function open(ref: Mark) {
    const current = s.latest()
    if (
      current.instance !== lib.instance ||
      current.generation !== lib.generation ||
      current.identity !== lib.identity
    )
      return
    const live = resolve(current, ref)
    if (!live) return
    record(live.ref)
    if (live.board) shelf.visit(live.board)
    else if (live.ref.type === 'plan') shelf.visitShelf({ type: 'plan', id: live.ref.id }, live.ref.item)
    else if (live.ref.type === 'card' && live.item) {
      const { id, folder } = live.item
      const parent = current.boards?.find((b) => b.id === live.ref.board)
      const list = live.ref.plan
      if (parent) shelf.visit(parent)
      else {
        const destination: Place =
          list && current.steps.some((step) => step.plan === list && step.item === id)
            ? { type: 'plan', id: list }
            : live.ref.all
              ? { type: 'all', id: 0 }
              : folder
                ? { type: 'folder', id: folder }
                : { type: 'inbox', id: 0 }
        shelf.visitShelf(destination, id)
      }
      const reader = positionFor(bookmarks(files), live.item) && live.item.attachment
      show({ type: 'detail', id, reader })
    }
  }
  function clear() {
    if (!key || previous.current.key !== key) return
    const cleared = clearBookmarks(files)
    if (!write([]) || !cleared) toast.error(tr('Не удалось полностью очистить историю на этом устройстве.'))
  }
  return { entries: recent, open, onCurrent, clear }
}

export type Resume = ReturnType<typeof useResume>
export function ResumeRow({
  resume,
  done,
  onClear,
}: {
  resume: Resume
  done: () => void
  onClear: () => void
}) {
  const first = resume.entries[0]
  if (!first) return null
  const open = (ref: Mark) => {
    done()
    resume.open(ref)
  }
  return (
    <div className="resume-row">
      <button
        className="resume-open"
        aria-label={tr('Продолжить')}
        aria-description={first.position ? first.title + ' · ' + positionLabel(first.position) : first.title}
        title={first.title}
        onClick={() => open(first.ref)}
      >
        <History aria-hidden />
        <span>
          {tr('Продолжить')}
          <small>{first.title}</small>
          {first.position && <small className="tabular-nums">{positionLabel(first.position)}</small>}
        </span>
      </button>
      <Menu
        items={[
          ...resume.entries.map(({ ref, title, context, position }) => ({
            name: position ? title + ' · ' + positionLabel(position) : context + ' · ' + title,
            icon:
              ref.type === 'board' ? (
                <Presentation />
              ) : ref.type === 'plan' ? (
                <ClipboardList />
              ) : position && 'seconds' in position ? (
                <CirclePlay />
              ) : (
                <FileText />
              ),
            on: () => open(ref),
          })),
          'line',
          {
            name: tr('Очистить историю'),
            icon: <ListX />,
            on: () => {
              resume.clear()
              onClear()
            },
          },
        ]}
      >
        <button
          className={first.position ? 'resume-menu min-h-11' : 'resume-menu'}
          aria-label={tr('Недавние')}
        >
          <ChevronDown />
        </button>
      </Menu>
    </div>
  )
}
