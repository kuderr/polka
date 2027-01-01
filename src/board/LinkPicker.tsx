import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { ArrowLeft, Crosshair, LoaderCircle, Presentation } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { explain } from '../api'
import { BoardDirectory, BoardFilter } from '../BoardDirectory'
import { tr } from '../i18n'
import { keepActiveFocus } from '../MenuItems'
import { alias, type BoardInfo } from '../model'
import { Modal, RemoteImage } from '../ui'
import type { Store } from '../useLibrary'
import type { BoardDocument, BoardFile } from './document'
import { boardItems } from './images'
import type { LinkTarget } from './LinkCard'
import { anchorAt, anchorImages, anchorSketch } from './anchorPreview'
import { anchorOptions, validDestination } from './links'
import type { BoardLink, Scene } from './scene'

type Pick = { s: Store; doc: BoardDocument; choose: (target: BoardLink) => void }

export function LinkPicker({
  s,
  doc,
  catalog,
  choose,
  close,
}: Pick & {
  catalog: ReadonlyMap<number, LinkTarget>
  close: () => void
}) {
  const [id, select] = useState(0)
  const [expanded, expand] = useState(false)
  const selected = catalog.get(id)
  const board = selected && !selected.trashed ? selected.board : undefined
  return (
    <Modal
      title={tr('Ссылка на доску')}
      close={close}
      width="link-picker sm:max-w-md"
      onCloseAutoFocus={keepActiveFocus}
    >
      {!id ? (
        <BoardDirectory lib={s.lib} active={doc.file.id} scope={doc.file.scope} visit={(b) => select(b.id)} />
      ) : (
        <>
          <button
            type="button"
            className="link-destination"
            aria-label={tr('Назад') + ' · ' + tr('Доски')}
            aria-description={[board?.name, selected?.parent, '#' + id].filter(Boolean).join(' · ')}
            onClick={() => {
              select(0)
              expand(false)
            }}
          >
            <ArrowLeft />
            <span>
              <strong>{board?.name || tr('Доска не найдена')}</strong>
              <small>
                {selected?.parent} · #{id}
              </small>
            </span>
          </button>
          {board && (
            <>
              <div className="link-kinds" role="group" aria-label={board.name}>
                <Button
                  autoFocus
                  variant={expanded ? 'outline' : 'default'}
                  onClick={() => choose({ board: id })}
                >
                  <Presentation />
                  {tr('Вся доска')}
                </Button>
                <Button
                  variant={expanded ? 'default' : 'outline'}
                  aria-expanded={expanded}
                  aria-controls={expanded ? 'board-link-anchors' : undefined}
                  onClick={() => expand(!expanded)}
                >
                  <Crosshair />
                  {tr('К блоку')}
                </Button>
              </div>
              {expanded && (
                <Anchors s={s} doc={doc} board={board} choose={choose} key={board.id + '.' + board.version} />
              )}
            </>
          )}
        </>
      )}
    </Modal>
  )
}

// Asking for the whole board never downloads its scene. Anchor search only
// runs against the chosen board and drops the results on navigation.
function Anchors({ s, doc, board, choose }: Pick & { board: BoardInfo }) {
  const [attempt, retry] = useState(0)
  const generation = s.lib.generation ?? s.lib.identity
  const request = useMemo(
    () => ({ api: s.api, board, doc, generation, attempt }),
    [s.api, board.id, board.version, doc, generation, attempt]
  )
  const [result, loaded] = useState<{ request: typeof request; scene?: Scene; error?: string }>()
  const currentResult = result?.request === request ? result : undefined
  const scene = board.id === doc.file.id ? doc.file.scene : currentResult?.scene
  const error = currentResult?.error
  const [term, filter] = useState('')
  const [limit, show] = useState(60)
  const [current, highlight] = useState('')
  const [hovered, hover] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (request.board.id === request.doc.file.id) return
    const controller = new AbortController()
    const { signal } = controller
    void request.api
      .rpc<BoardFile>('board', { id: request.board.id }, signal)
      .then((file) => {
        if (signal.aborted) return
        validDestination(request.board, file)
        loaded({ request, scene: file.scene })
      })
      .catch((error) => {
        if (!signal.aborted) loaded({ request, error: explain(error) })
      })
    return () => controller.abort()
  }, [request])
  const items = useMemo(() => scene && boardItems(scene.nodes, s.lib.items), [scene, s.lib.items])
  const entries = useMemo(
    () => (scene && items ? anchorOptions(scene, items, new Map(s.lib.boards?.map((b) => [b.id, b]))) : []),
    [scene, items, s.lib.boards]
  )
  const words = alias(term.trim()).split(/\s+/)
  const matches = term.trim()
    ? entries.filter((entry) => words.every((word) => entry.terms.includes(word)))
    : entries
  const sketch = useMemo(() => scene && anchorSketch(scene, entries), [scene, entries])
  const activeEntry = matches.find(({ block }) => block.id === current) ?? matches[0]
  const active = activeEntry?.block
  const images = useMemo(
    () => (items ? anchorImages(entries, items, active?.id) : []),
    [entries, items, active?.id]
  )
  const pick = (node: string) => choose({ board: board.id, node })
  function previewTarget(e: MouseEvent<SVGSVGElement>) {
    const matrix = e.currentTarget.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    return anchorAt(matches, point.x, point.y)
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (
      e.nativeEvent.isComposing ||
      e.nativeEvent.keyCode === 229 ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return
    if (e.key === 'Enter' && e.target === field.current) {
      e.preventDefault()
      if (active) pick(active.id)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.link-nodes button'))
      const i = buttons.indexOf(e.target as HTMLButtonElement)
      if (i === -1 && e.key === 'ArrowUp') buttons.at(-1)?.focus()
      else (buttons[i + (e.key === 'ArrowDown' ? 1 : -1)] ?? field.current)?.focus()
    }
  }
  return (
    <div id="board-link-anchors" onKeyDown={keys} className="link-anchors board-directory">
      <BoardFilter
        input={field}
        label={tr('Найти блок')}
        query={term}
        search={(value) => {
          filter(value)
          highlight('')
          show(60)
        }}
      />
      {sketch && active && (
        <figure className="anchor-figure">
          <svg
            className="anchor-preview"
            aria-hidden="true"
            focusable="false"
            viewBox={sketch.viewBox}
            preserveAspectRatio="xMidYMid meet"
            data-hovered={hovered || undefined}
            onPointerMove={(e) => {
              const entry = previewTarget(e)
              hover(!!entry)
              if (entry) highlight(entry.block.id)
            }}
            onPointerLeave={() => hover(false)}
            onClick={(e) => {
              const entry = previewTarget(e)
              if (entry) pick(entry.block.id)
            }}
          >
            <path
              d={sketch.wires}
              fill="none"
              stroke="var(--muted-foreground)"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={sketch.boxes}
              fill="var(--muted-foreground)"
              stroke="var(--muted-foreground)"
              strokeWidth="14"
              strokeLinejoin="round"
              opacity=".28"
            />
            {images.map(({ block, hash, name }) => (
              <foreignObject
                key={block.id + '.' + hash}
                x={block.x}
                y={block.y}
                width={block.w}
                height={block.h}
              >
                <div className="anchor-image">
                  <span>{name}</span>
                  <RemoteImage hash={hash} api={s.api} large />
                </div>
              </foreignObject>
            ))}
            <rect
              x={active.x - 7}
              y={active.y - 7}
              width={active.w + 14}
              height={active.h + 14}
              rx={7}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth={3}
              strokeDasharray="6 3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <figcaption title={activeEntry?.name}>
            {activeEntry?.name} · {active.id}
          </figcaption>
        </figure>
      )}
      {error ? (
        <div className="anchor-error">
          <p role="alert" className="text-sm text-destructive wrap-anywhere">
            {error}
          </p>
          <Button variant="outline" onClick={() => retry(attempt + 1)}>
            {tr('Повторить')}
          </Button>
        </div>
      ) : !scene ? (
        <LoaderCircle className="animate-spin" />
      ) : !matches.length ? (
        <p role="status">{tr('Ничего не найдено')}</p>
      ) : (
        <div className="link-nodes">
          {matches.slice(0, limit).map(({ block, name }) => (
            <button
              type="button"
              key={block.id}
              aria-current={active?.id === block.id || undefined}
              onClick={() => pick(block.id)}
              onMouseEnter={() => highlight(block.id)}
              onFocus={() => highlight(block.id)}
            >
              <span title={name}>{name}</span>
              <small>{block.id}</small>
            </button>
          ))}
          {limit < matches.length && (
            <Button variant="ghost" onClick={() => show(limit + 60)}>
              {tr('Показать ещё')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
