import { useBodyQuery } from '../useBodyQuery'
import { useFullItem } from '../useFullItem'
import type { Api } from '../api'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import type { Viewport } from '@xyflow/react'
import { Input } from '@/components/ui/input'
import { tr } from '../i18n'
import type { Item } from '../model'
import { TagSuggestions } from '../TagControls'
import { resolveShortcut, withShortcut } from '../shortcuts'
import { Hint, SearchStatus } from '../ui'
import { findOnBoard, matchBlocks, matchExcerpt } from './find'
import type { BoardPosition } from './linkTypes'
import type { BoardView } from './useBoardView'
import type { Graph } from './Flow'
import type { Block } from './scene'
import './boardFind.css'

// Only the current hit pierces the direction/focus mask. The underlying scene,
// its selection and both view layers remain untouched throughout the preview.
function highlight(masked: Graph, full: Graph, id: string, blocks: Block[], area: BoardView['area']): Graph {
  const targets = new Set(blocks.map((b) => b.id))
  return {
    nodes: masked.nodes.map((node, i) => {
      if (!targets.has(node.id)) return node
      const visible = full.nodes[i]
      return {
        ...visible,
        className: visible.className + (node.id === id ? ' board-find-hit' : ' board-find-end'),
      }
    }),
    edges: masked.edges.map((edge, i) => {
      if (edge.id !== id) {
        // Keep the connection to the visible branch when previewing a neighbor.
        if (
          area &&
          !area.nodes.has(id) &&
          ((edge.source === id && area.nodes.has(edge.target)) ||
            (edge.target === id && area.nodes.has(edge.source)))
        )
          return full.edges[i]
        return edge
      }
      const visible = full.edges[i]
      return { ...visible, className: 'board-find-hit', data: { wire: visible.data!.wire, match: true } }
    }),
  }
}

type FindProps = {
  api: Api
  view: BoardView
  full: Graph
  items: ReadonlyMap<number, Item>
  blocked: boolean
  fit: (nodes: Block[]) => void
  restore: (viewport: Viewport) => void
  focus: (id?: string, previous?: HTMLElement | null) => void
  library?: () => void
}

export function useBoardFind({ api, view, full, items, blocked, fit, restore, focus, library }: FindProps) {
  const { scene, lib, direction } = view
  const [query, search] = useState<string>()
  const [current, select] = useState<string>()
  const [waiting, defer] = useState<{ step: number; accept: boolean }>()
  const field = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const routes = useRef<HTMLDivElement>(null)
  const origin = useRef<BoardPosition>(undefined)
  const trigger = useRef<HTMLElement | null>(null)
  const active = query !== undefined
  const boardNames = useMemo(
    () => (active && lib.boards ? new Map(lib.boards.map((board) => [board.id, board.name])) : undefined),
    [active, lib.boards]
  )
  const bodies = useBodyQuery(api, lib, query, items)
  const hits = useMemo(
    () => (query ? findOnBoard(scene, items, query, lib.tags, boardNames, bodies.hits) : []),
    [scene, items, query, lib.tags, boardNames, bodies.hits]
  )
  const start = current ? Math.max(0, hits.indexOf(current)) : 0
  const wrap = (step: number) => (start + (step % hits.length) + hits.length) % hits.length
  const index = waiting && !bodies.pending && hits.length ? wrap(waiting.step) : start
  const id = hits[index]
  const blocks = useMemo(() => (id ? matchBlocks(scene, id) : []), [scene, id])
  const graph = useMemo(
    () => (id ? highlight(view.graph, full, id, blocks, view.area) : view.graph),
    [id, blocks, view.graph, full, view.area]
  )
  const material = blocks.length === 1 ? blocks[0].item : undefined
  const fullMatch = useFullItem(api, material && bodies.hits?.has(material) ? items.get(material) : undefined)
  const excerpt = useMemo(
    () =>
      id && query ? matchExcerpt(scene, items, id, query, lib.tags, boardNames, fullMatch.item) : undefined,
    [id, scene, items, query, lib.tags, boardNames, fullMatch.item]
  )
  const outside =
    !bodies.pending && id && direction && !direction.area.nodes.has(id) && !direction.area.edges.has(id)
  const choices = outside ? view.directions.filter((d) => d.area.nodes.has(id) || d.area.edges.has(id)) : []

  function open() {
    if (active) {
      field.current?.focus()
      field.current?.select()
      return
    }
    origin.current = view.snapshot()
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    search('')
  }
  function change(text: string) {
    defer(undefined)
    select(undefined)
    search(text)
  }
  function close() {
    defer(undefined)
    origin.current = undefined
    trigger.current = null
    select(undefined)
    search(undefined)
  }
  function cancel(returnFocus = true) {
    const saved = origin.current
    if (!saved) return
    const previous = trigger.current
    view.restore(saved, true)
    close()
    if (returnFocus) focus(saved.selection.values().next().value, previous)
  }
  function cycle(step: number) {
    if (bodies.pending) defer((prev) => ({ step: (prev?.step ?? 0) + step, accept: false }))
    else if (hits.length) select(hits[wrap(step)])
    field.current?.focus({ preventScroll: true })
  }
  function confirm(tag?: number) {
    const saved = origin.current
    if (!saved || !id) return
    close()
    view.chooseResult(id, tag, saved)
    focus(id)
  }
  function choose() {
    if (bodies.pending) defer((prev) => ({ step: prev?.step ?? 0, accept: true }))
    else if (!outside) confirm(direction?.tag.id)
    else routes.current?.querySelector('button')?.focus()
  }

  // A body match can precede an already visible title. Apply rapid keyboard
  // or touch commands to the final reading order, never to the partial list.
  useLayoutEffect(() => {
    if (!waiting || bodies.pending) return
    defer(undefined)
    if (!id || blocked || bodies.error || !origin.current) return
    select(id)
    if (waiting.accept) choose()
  }, [waiting, bodies.pending, bodies.error, blocked, id])

  useLayoutEffect(() => {
    const saved = origin.current
    if (!saved || !active) return
    if (blocks.length) fit(blocks)
    else restore(saved.viewport)
  }, [active, blocks, excerpt])
  useEffect(() => {
    if (!active) return
    if (blocked) {
      cancel(false)
      return
    }
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target)) cancel(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  })
  function key(e: KeyboardEvent) {
    e.stopPropagation()
    const event = e.nativeEvent
    if (
      e.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.key === 'Process' ||
      event.key === 'Dead'
    )
      return
    const command = resolveShortcut(event, 'boardSearch')
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!e.repeat) cancel()
    } else if (command === 'search' && library) {
      e.preventDefault()
      cancel(false)
      library()
    } else if (command === 'boardFind') {
      e.preventDefault()
      open()
    } else if (command === 'save') {
      e.preventDefault()
      choose()
    } else if (e.target === field.current && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      if (!e.repeat) cycle(e.shiftKey ? -1 : 1)
    } else if (e.target instanceof HTMLElement && routes.current?.contains(e.target)) {
      const buttons = Array.from(routes.current.querySelectorAll('button'))
      const delta =
        e.key === 'ArrowDown' || e.key === 'ArrowRight'
          ? 1
          : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
            ? -1
            : 0
      if (delta && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        const index = buttons.findIndex((b) => b === e.target)
        buttons[(index + delta + buttons.length) % buttons.length]?.focus()
      }
    }
  }

  const title = tr('Поиск по доске')
  const previous = tr('Предыдущее совпадение')
  const next = tr('Следующее совпадение')
  const accept = tr('Выбрать на доске')
  const dismiss = tr('Закрыть поиск')
  const unavailable = !hits.length && !bodies.pending
  const count = bodies.pending
    ? '…'
    : hits.length
      ? tr('{index} из {total}', { index: index + 1, total: hits.length })
      : ''
  const bar = active && (
    <div
      className="board-find glass-bar"
      ref={panel}
      role="search"
      aria-label={title}
      aria-busy={bodies.pending}
      onKeyDown={key}
    >
      <div className="board-find-row">
        <div className="board-find-query">
          <Search aria-hidden />
          <Input
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label={title}
            placeholder={lib.tags?.length ? tr('Текст или #тег') : title}
            value={query}
            ref={field}
            onChange={(e) => change(e.target.value)}
          />
          {count && (
            <span className="board-find-count" role="status">
              {count}
            </span>
          )}
          <TagSuggestions input={field} query={query} tags={lib.tags} onSelect={change} />
        </div>
        <Hint label={previous + ' · Shift + Enter'}>
          <button
            type="button"
            className="board-action"
            aria-label={previous}
            disabled={unavailable}
            onClick={() => cycle(-1)}
          >
            <ChevronUp />
          </button>
        </Hint>
        <Hint label={next + ' · Enter'}>
          <button
            type="button"
            className="board-action"
            aria-label={next}
            disabled={unavailable}
            onClick={() => cycle(1)}
          >
            <ChevronDown />
          </button>
        </Hint>
        <Hint label={withShortcut(accept, 'save')}>
          <button
            type="button"
            className="board-action board-find-confirm"
            aria-label={accept}
            disabled={unavailable}
            onClick={choose}
          >
            <Check />
          </button>
        </Hint>
        <Hint label={dismiss + ' · Esc'}>
          <button type="button" className="board-action" aria-label={dismiss} onClick={() => cancel()}>
            <X />
          </button>
        </Hint>
      </div>
      {bodies.error ? (
        <SearchStatus {...bodies} />
      ) : (
        (excerpt || (query.trim() && (!hits.length || fullMatch.error))) && (
          <div className="board-find-snippet" aria-live="polite" aria-atomic="true">
            {excerpt ? (
              <bdi>
                {excerpt.before}
                {excerpt.match && <mark>{excerpt.match}</mark>}
                {excerpt.after}
              </bdi>
            ) : (
              fullMatch.error || (bodies.pending ? tr('Ищем в заметках…') : tr('Совпадений нет'))
            )}
          </div>
        )
      )}
      {outside && (
        <div className="board-find-routes" role="group" aria-label={tr('Открыть результат')} ref={routes}>
          <span>{tr('Вне текущего направления')}</span>
          {choices.map(({ tag, color }) => (
            <button type="button" key={tag.id} onClick={() => confirm(tag.id)}>
              <span className="direction-dot" style={{ backgroundColor: color }} />
              <bdi>{tag.name}</bdi>
            </button>
          ))}
          <button type="button" onClick={() => confirm()}>
            {tr('Вся карта')}
          </button>
        </div>
      )}
    </div>
  )
  return { bar, open, active, cancel, graph, origin }
}
