import {
  createContext,
  Fragment,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ChevronDown, ChevronUp, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from './i18n'
import { chain, containsSecret, type Item, type Library } from './model'
import { parseTagQuery } from './tags'
import { linkedText, type DecorateText } from './NoteLink'
import { useCardMarkup } from './CardMarkdown'
import type { parseCardNotes } from './cardNotes'
import { passageMatcher } from './passages'
import { resolveShortcut } from './shortcuts'

type Field = 'text' | 'task' | 'link' | 'title' | 'description' | 'filename' | 'url' | 'folder'
type Run = { field: Field; first: number; ranges: number[]; hidden?: string; line?: number }
type Notes = ReturnType<typeof parseCardNotes>
export const PassageIndex = createContext(0)

function Marked({ text, run }: { text: string; run: Run }) {
  const { first, ranges } = run
  const active = useContext(PassageIndex) - first
  // A single letter can occur a million times. Keep all occurrences navigable
  // without mounting a million elements (or re-parsing Markdown on each step).
  const start = 2 * Math.max(0, active - 80)
  const end = Math.min(ranges.length, 2 * (active + 81))
  if (start >= end) return text
  const pieces: ReactNode[] = []
  let from = 0
  for (let i = start; i < end; i += 2) {
    pieces.push(
      <Fragment key={i}>
        {text.slice(from, ranges[i])}
        <mark data-active={i === 2 * active || undefined}>{text.slice(ranges[i], ranges[i + 1])}</mark>
      </Fragment>
    )
    from = ranges[i + 1]
  }
  return (
    <>
      {pieces}
      {text.slice(from)}
    </>
  )
}

function passages(
  item: Item,
  notes: Notes,
  folder: string,
  query: string,
  markup: ReturnType<typeof useCardMarkup>
) {
  if (!query || !markup.ready) return
  const find = passageMatcher(query)
  const runs: Run[] = []
  const lines = new Map<number, ReactNode>()
  let count = 0
  function match(text: string, field: Field, line?: number, hidden = false) {
    if (!text) return text
    const ranges = find(text)
    if (!ranges.length) return text
    const run = { field, first: count, ranges, line, hidden: hidden ? text : undefined }
    runs.push(run)
    count += ranges.length / 2
    return hidden ? text : <Marked text={text} run={run} />
  }
  const decorate =
    (field: Field, line?: number): DecorateText =>
    (text, href) => {
      const label = match(text, field, line)
      if (href && href !== text) match(href, 'url', line, true)
      return label
    }
  // Start in the note, even when Polka derived the title from its first line.
  // Count only authored text, never controls, fetched link titles or tag names.
  const body = markup.render(decorate('text'))
  for (const task of notes.tasks) {
    if (!find(task.text).length) continue
    const before = count
    const value = linkedText(task.text, decorate('task', task.line))
    if (count > before) lines.set(task.line, value)
  }
  for (const link of notes.links) {
    const label = decorate('link', link.line)(link.title, link.url)
    if (label !== link.title) lines.set(link.line, label)
  }
  // A query can also match Markdown syntax omitted from the rendered note.
  if (!count) match(item.body, 'text', undefined, true)
  const title = match(item.title, 'title')
  const description = match(item.description, 'description')
  match(item.filename, 'filename', undefined, true)
  match(item.url, 'url', undefined, true)
  // A folder explains why the card appeared, but is not a passage in the card.
  if (!count) {
    const ranges = find(folder)
    if (ranges.length) runs.push({ field: 'folder', first: 0, ranges, hidden: folder })
  }
  return { body, title, description, lines, count, runs }
}

function fieldLabel(field: Field) {
  switch (field) {
    case 'text':
      return tr('Текст')
    case 'task':
      return tr('Задача')
    case 'link':
      return tr('Текст ссылки')
    case 'title':
      return tr('Название')
    case 'description':
      return tr('Описание')
    case 'filename':
      return tr('Имя файла')
    case 'url':
      return tr('Ссылка')
    case 'folder':
      return tr('Папка')
  }
}

// A filename or link destination may have no displayed text node. Show just
// the relevant context, keeping any private URL parameters out of the bar.
function context(run: Run, index: number) {
  const text = run.hidden!
  const at = (index - run.first) * 2
  const start = run.ranges[at]
  const end = run.ranges[at + 1]
  const padding = containsSecret(text) ? 0 : 14
  const before = padding ? [...text.slice(Math.max(0, start - 30), start)].slice(-padding).join('') : ''
  const after = [...text.slice(end, end + 58)].slice(0, padding * 2).join('')
  return (
    <span className="passage-context">
      <span>
        {start > before.length && '…'}
        {before}
      </span>
      <mark data-active>{text.slice(start, end)}</mark>
      <span className="truncate">
        {after}
        {end + after.length < text.length && '…'}
      </span>
    </span>
  )
}

function PassageBar({
  query,
  current,
  index,
  count,
  step,
}: {
  query: string
  current?: Run
  index: number
  count: number
  step: (delta: number) => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const interrupted = useRef(false)
  const waiting = useRef(false)
  useLayoutEffect(() => {
    const shell = bar.current?.closest('.detail-shell')
    if (!shell) return
    // A slow Markdown parse or image decode must not move the reader back
    // after they scroll, type or activate a different control.
    // The scroll event may arrive a frame after the worker. Check both the
    // wide panes and the single narrow viewport before the first reveal.
    const moved =
      waiting.current &&
      Array.from(shell.querySelectorAll('[data-slot=scroll-area-viewport]')).some(
        (pane) => pane.scrollTop || pane.scrollLeft
      )
    waiting.current = !current
    if (current?.hidden || interrupted.current || moved) {
      interrupted.current = false
      return
    }
    const stop = new AbortController()
    const options = { capture: true, signal: stop.signal }
    const mark = shell.querySelector<HTMLElement>('.detail-columns mark[data-active]')
    if (mark) {
      // A scrollbar, accessibility command or script can scroll the reader
      // without a pointer event here. A resize can beat the next scroll event.
      // Only follow the match while the pane is still where we left it.
      const panes = Array.from(shell.querySelectorAll('[data-slot=scroll-area-viewport]')).filter((pane) =>
        pane.contains(mark)
      )
      let offsets: number[] = []
      const follow = (block: 'center' | 'nearest') => {
        if (stop.signal.aborted) return
        if (offsets.some((top, index) => panes[index].scrollTop !== top)) {
          stop.abort()
          return
        }
        shell.querySelector<HTMLElement>('.detail-columns mark[data-active]')?.scrollIntoView({
          block,
          inline: 'nearest',
          behavior: 'instant',
        })
        offsets = panes.map((pane) => pane.scrollTop)
      }
      const reveal = () => follow('center')
      reveal()
      shell.addEventListener('load', reveal, options)
      // A width change can grow the cover enough to move the active line
      // below the fold. Preserve it until the reader chooses another spot.
      const fit = new ResizeObserver(() => follow('nearest'))
      for (const element of shell.querySelectorAll('.detail-main, .detail-columns')) fit.observe(element)
      stop.signal.addEventListener('abort', () => fit.disconnect())
    }
    const cancel = (event: Event) => {
      if (
        event.type !== 'wheel' &&
        event.target instanceof Element &&
        event.target.closest('.card-screen-toggle, .card-info-toggle')
      )
        return
      if (event instanceof KeyboardEvent && (resolveShortcut(event) === 'zenCard' || event.code === 'KeyI'))
        return
      interrupted.current = !current
      stop.abort()
    }
    for (const event of ['pointerdown', 'wheel', 'touchstart', 'keydown'])
      shell.addEventListener(event, cancel, options)
    return () => stop.abort()
  }, [current, index])

  const previous = tr('Предыдущее совпадение')
  const next = tr('Следующее совпадение')
  return (
    <div
      className="card-passages"
      role="group"
      tabIndex={-1}
      ref={bar}
      aria-label={tr('Совпадения в карточке')}
      aria-keyshortcuts={count > 1 ? 'Enter Shift+Enter' : undefined}
      aria-busy={!current}
      data-field={current?.field}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          e.keyCode === 229 ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          count < 2
        )
          return
        const enter = e.key === 'Enter' && (e.target === e.currentTarget || e.shiftKey)
        if (!enter && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        step(e.key === 'ArrowUp' || (enter && e.shiftKey) ? -1 : 1)
      }}
    >
      <Search aria-hidden />
      <span className="passage-query truncate" dir="auto">
        {current?.hidden ? context(current, index) : query}
      </span>
      <span className="passage-position" role="status" aria-atomic="true">
        {current ? (
          <>
            <span className="truncate">{fieldLabel(current.field)}</span>
            {!!count && (
              <span className="passage-count">
                {tr('{index} из {total}', { index: index + 1, total: count })}
              </span>
            )}
          </>
        ) : (
          tr('Ищем в заметках…')
        )}
      </span>
      {count > 1 && (
        <>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={previous}
            title={previous + ' · Shift + Enter'}
            onClick={() => step(-1)}
          >
            <ChevronUp />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={next}
            title={next + ' · Enter'}
            onClick={() => step(1)}
          >
            <ChevronDown />
          </Button>
        </>
      )}
    </div>
  )
}

export function useCardPassages(item: Item, notes: Notes, lib: Library, search: string, reading: boolean) {
  const markup = useCardMarkup(reading ? notes.text : '')
  const parsed = reading && search ? parseTagQuery(search, lib.tags) : undefined
  const query = parsed && !parsed.missing ? parsed.text : ''
  const folder = useMemo(
    () =>
      query &&
      chain(lib.folders, item.folder)
        .map((f) => f.name)
        .join(' / '),
    [query, lib.folders, item.folder]
  )
  const view = useMemo(
    () => passages(item, notes, folder, query, markup),
    [item, notes, folder, query, markup]
  )
  const [cursor, set] = useState<{ item: Item; index: number }>()
  const count = view?.count ?? 0
  const index = cursor?.item === item && cursor.index < count ? cursor.index : 0
  const current = view?.runs.find((run) => index < run.first + run.ranges.length / 2)
  const step = (delta: number) => set({ item, index: (index + delta + count) % count })
  return {
    ...view,
    body: view?.body ?? markup.render(),
    current,
    index,
    bar:
      query && (current || !markup.ready) ? (
        <PassageBar query={query} current={current} count={count} index={index} step={step} />
      ) : null,
  }
}
